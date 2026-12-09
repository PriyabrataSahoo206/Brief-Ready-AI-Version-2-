import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import type { BriefRecord, BriefReadyDatabase } from '../db.ts';
import type { AuthenticatedRequest } from '../../src/server/auth.ts';
import type { BriefSessionState } from '../../src/types/brief.ts';
import {
  mergeReanalysisResult,
  preprocessClientText,
} from '../../src/utils/briefLogic.ts';
import {
  extractBriefTrackingCode,
  getBriefTrackingCode,
  isValidE164,
  normalizePhoneToE164,
} from '../../src/utils/contactValidation.ts';

export const META_GRAPH_API_VERSION = 'v25.0';
const PHONE_NUMBER_ID_REGEX = /^\d{5,25}$/;
const WA_DIGITS_REGEX = /^\d{7,15}$/;
const MAX_WHATSAPP_TEXT_CHARS = 4096;

export type WhatsAppDeliveryState = 'sent' | 'delivered' | 'read' | 'failed' | 'received';

export interface WhatsAppContactRecord {
  waId: string; // Digits only (e.g. 14155552671)
  phoneE164: string; // E.164 (e.g. +14155552671)
  profileName: string; // Real WhatsApp profile.name or user-entered label
  ownerUserId: string | null; // null = discovered via webhook before claim
  linkedBriefId: string | null;
  linkedBriefCode: string | null;
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppMessageRecord {
  id: string;
  metaMessageId: string; // wamid.* deduplication key
  waId: string; // Contact digits-only wa_id
  phoneE164: string;
  ownerUserId: string | null;
  direction: 'inbound' | 'outbound';
  body: string;
  messageType: string;
  status: WhatsAppDeliveryState;
  errorCode?: number;
  errorMessage?: string;
  linkedBriefId?: string | null;
  autoSyncedBriefId?: string | null;
  autoSyncedVersion?: number | null;
  autoSyncStatus?: 'synced' | 'skipped' | 'error' | null;
  autoSyncNote?: string | null;
  timestamp: string;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppThreadView {
  contact: WhatsAppContactRecord;
  messages: WhatsAppMessageRecord[];
}

export interface WhatsAppRuntimeOverride {
  accessToken?: string;
  phoneNumberId?: string;
  verifyToken?: string;
}

export interface WhatsAppConnectionStatus {
  connected: boolean;
  apiVersion: string;
  source: 'env' | 'runtime' | 'none';
  phoneNumberId: string;
  accessTokenConfigured: boolean;
  accessTokenPreview: string;
  verifyTokenConfigured: boolean;
  webhookCallbackPath: string;
  webhookCallbackUrl: string;
  hasRuntimeOverride: boolean;
  missingFields: string[];
}

export interface MetaSendResult {
  ok: true;
  metaMessageId: string;
  waId: string;
  phoneE164: string;
  taggedBody: string;
  briefCode: string | null;
  contact: WhatsAppContactRecord;
  message: WhatsAppMessageRecord;
}

export interface MetaSendErrorResult {
  ok: false;
  statusCode: number;
  code: 'UNCONFIGURED' | 'INVALID_PHONE' | 'INVALID_INPUT' | 'OUTSIDE_24H_WINDOW' | 'META_API_ERROR';
  error: string;
  metaErrorCode?: number;
  waMeFallbackUrl?: string;
  contact?: WhatsAppContactRecord;
  message?: WhatsAppMessageRecord;
}

export interface ParsedWebhookContact {
  waId: string;
  phoneE164: string;
  profileName: string;
}

export interface ParsedWebhookInboundMessage {
  metaMessageId: string;
  waId: string;
  phoneE164: string;
  body: string;
  messageType: string;
  timestampIso: string;
}

export interface ParsedWebhookStatusUpdate {
  metaMessageId: string;
  recipientWaId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestampIso: string;
  errorCode?: number;
  errorMessage?: string;
}

export interface ParsedMetaWebhookBatch {
  contacts: ParsedWebhookContact[];
  messages: ParsedWebhookInboundMessage[];
  statuses: ParsedWebhookStatusUpdate[];
}

interface WhatsAppStoreSchema {
  contacts: WhatsAppContactRecord[];
  messages: WhatsAppMessageRecord[];
}

function createEmptyWhatsAppStore(): WhatsAppStoreSchema {
  return { contacts: [], messages: [] };
}

function cloneJson<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

/**
 * Normalizes any real phone input into Meta Cloud API digits-only `wa_id` and E.164 `+digits`.
 * Rejects invalid/too-short numbers.
 */
export function normalizeWhatsAppNumber(
  rawPhone: string,
  fallbackDialCode?: string
): { valid: true; waId: string; phoneE164: string } | { valid: false; error: string } {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Enter a valid client WhatsApp phone number in international format (e.g. +14155552671).',
    };
  }

  let candidate = normalizePhoneToE164(trimmed, fallbackDialCode);
  if (!candidate.startsWith('+') && /^\d{7,15}$/.test(candidate)) {
    candidate = `+${candidate}`;
  }

  if (!isValidE164(candidate)) {
    return {
      valid: false,
      error:
        'Phone number must be a valid international E.164 number with country code (e.g. +14155552671 or +919876543210).',
    };
  }

  const digits = candidate.slice(1);
  if (!WA_DIGITS_REGEX.test(digits)) {
    return {
      valid: false,
      error: 'Phone number must contain 7 to 15 digits including the country code.',
    };
  }

  return { valid: true, waId: digits, phoneE164: candidate };
}

/**
 * Validates Meta Phone Number ID to strictly numeric characters to prevent path/URL injection.
 */
export function isValidMetaPhoneNumberId(value: string): boolean {
  return PHONE_NUMBER_ID_REGEX.test((value || '').trim());
}

/**
 * Appends `[BriefReady #BR-<shortId>]` tracking tag to an outbound WhatsApp clarification message
 * if a briefId is attached and the tag is not already present.
 */
export function formatTrackedWhatsAppMessage(rawBody: string, briefId?: string | null): {
  body: string;
  briefCode: string | null;
} {
  const trimmed = (rawBody || '').trim();
  if (!briefId || !briefId.trim()) {
    return { body: trimmed, briefCode: null };
  }
  const code = getBriefTrackingCode(briefId);
  const tag = `[BriefReady #${code}]`;
  const existingPattern = new RegExp(`\\[BriefReady\\s*#${code}\\]`, 'i');
  if (existingPattern.test(trimmed)) {
    return { body: trimmed, briefCode: code };
  }
  return {
    body: `${tag}\n\n${trimmed}`,
    briefCode: code,
  };
}

/**
 * Builds a safe, validated `https://wa.me/<digits>?text=<encoded>` fallback URL.
 */
export function buildWaMeFallbackUrl(waIdDigits: string, messageText: string): string {
  const cleanDigits = (waIdDigits || '').replace(/\D/g, '');
  if (!WA_DIGITS_REGEX.test(cleanDigits)) {
    return '';
  }
  const encoded = encodeURIComponent((messageText || '').trim().slice(0, MAX_WHATSAPP_TEXT_CHARS));
  return `https://wa.me/${cleanDigits}?text=${encoded}`;
}

/**
 * Detects whether a Meta Graph API error indicates the 24-hour customer service window expired (code 131047).
 */
export function isMetaOutside24hWindowError(metaPayload: unknown): {
  isOutsideWindow: boolean;
  errorCode?: number;
  errorMessage: string;
} {
  const errObj =
    metaPayload && typeof metaPayload === 'object' && 'error' in metaPayload
      ? (metaPayload as { error?: Record<string, unknown> }).error
      : undefined;

  const code = typeof errObj?.code === 'number' ? errObj.code : undefined;
  const subcode = typeof errObj?.error_subcode === 'number' ? errObj.error_subcode : undefined;
  const rawMessage =
    typeof errObj?.message === 'string' && errObj.message.trim()
      ? errObj.message.trim()
      : 'Meta WhatsApp Cloud API rejected the request.';
  const errorDataDetails =
    errObj?.error_data &&
    typeof errObj.error_data === 'object' &&
    'details' in errObj.error_data &&
    typeof (errObj.error_data as { details?: unknown }).details === 'string'
      ? (errObj.error_data as { details: string }).details
      : '';

  const combined = `${rawMessage} ${errorDataDetails}`.trim();
  const isOutsideWindow =
    code === 131047 ||
    subcode === 131047 ||
    /re-engagement/i.test(combined) ||
    /more than 24 hours/i.test(combined) ||
    /24[- ]hour/i.test(combined);

  return {
    isOutsideWindow,
    errorCode: code ?? subcode,
    errorMessage: errorDataDetails ? `${rawMessage} (${errorDataDetails})` : rawMessage,
  };
}

/**
 * Constant-time string comparison for Meta webhook verify_token validation.
 */
export function timingSafeTokenEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies Meta GET /api/webhooks/whatsapp subscription challenge.
 */
export function verifyMetaWebhookChallenge(params: {
  mode: unknown;
  verifyToken: unknown;
  challenge: unknown;
  expectedVerifyToken: string;
}): { ok: true; challenge: string } | { ok: false; statusCode: number; error: string } {
  const mode = typeof params.mode === 'string' ? params.mode : '';
  const providedToken = typeof params.verifyToken === 'string' ? params.verifyToken : '';
  const challenge = typeof params.challenge === 'string' ? params.challenge : '';

  if (!params.expectedVerifyToken.trim()) {
    return {
      ok: false,
      statusCode: 403,
      error: 'META_WA_VERIFY_TOKEN is not configured on the server.',
    };
  }

  if (mode !== 'subscribe' || !challenge) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Invalid webhook verification mode or missing challenge.',
    };
  }

  if (!timingSafeTokenEquals(providedToken, params.expectedVerifyToken.trim())) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Webhook verify_token mismatch.',
    };
  }

  return { ok: true, challenge };
}

function unixSecondsToIso(rawTs: unknown): string {
  const num =
    typeof rawTs === 'number'
      ? rawTs
      : typeof rawTs === 'string' && /^\d+$/.test(rawTs.trim())
      ? Number(rawTs.trim())
      : NaN;
  if (Number.isFinite(num) && num > 0) {
    return new Date(num * 1000).toISOString();
  }
  return new Date().toISOString();
}

function extractInboundMessageBody(msg: Record<string, unknown>): {
  body: string;
  messageType: string;
} {
  const type = typeof msg.type === 'string' ? msg.type.toLowerCase() : 'text';

  if (type === 'text') {
    const textObj = msg.text as { body?: unknown } | undefined;
    const body = typeof textObj?.body === 'string' ? textObj.body.trim() : '';
    return { body: body.slice(0, MAX_WHATSAPP_TEXT_CHARS), messageType: 'text' };
  }

  if (type === 'button') {
    const btn = msg.button as { text?: unknown; payload?: unknown } | undefined;
    const text =
      (typeof btn?.text === 'string' && btn.text.trim()) ||
      (typeof btn?.payload === 'string' && btn.payload.trim()) ||
      '';
    return { body: text.slice(0, MAX_WHATSAPP_TEXT_CHARS), messageType: 'button' };
  }

  if (type === 'interactive') {
    const interactive = msg.interactive as
      | {
          button_reply?: { title?: unknown };
          list_reply?: { title?: unknown; description?: unknown };
        }
      | undefined;
    const title =
      (typeof interactive?.button_reply?.title === 'string' &&
        interactive.button_reply.title.trim()) ||
      (typeof interactive?.list_reply?.title === 'string' && interactive.list_reply.title.trim()) ||
      '';
    const desc =
      typeof interactive?.list_reply?.description === 'string'
        ? interactive.list_reply.description.trim()
        : '';
    const combined = [title, desc].filter(Boolean).join(' — ');
    return { body: combined.slice(0, MAX_WHATSAPP_TEXT_CHARS), messageType: 'interactive' };
  }

  const mediaObj = msg[type] as { caption?: unknown; filename?: unknown } | undefined;
  const caption = typeof mediaObj?.caption === 'string' ? mediaObj.caption.trim() : '';
  const filename = typeof mediaObj?.filename === 'string' ? mediaObj.filename.trim() : '';
  if (caption) {
    return {
      body: `[${type}${filename ? `: ${filename}` : ''}] ${caption}`.slice(
        0,
        MAX_WHATSAPP_TEXT_CHARS
      ),
      messageType: type,
    };
  }

  return {
    body: `[Received ${type} attachment${filename ? `: ${filename}` : ''}]`,
    messageType: type,
  };
}

/**
 * Pure parser for Meta WhatsApp Cloud API `entry[].changes[].value` webhook payloads.
 * Extracts real contacts[], messages[], and statuses[].
 */
export function parseMetaWebhookPayload(payload: unknown): ParsedMetaWebhookBatch {
  const result: ParsedMetaWebhookBatch = {
    contacts: [],
    messages: [],
    statuses: [],
  };

  if (!payload || typeof payload !== 'object') {
    return result;
  }

  const entries = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) {
    return result;
  }

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const changes = (entry as { changes?: unknown }).changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      if (!change || typeof change !== 'object') continue;
      const value = (change as { value?: unknown }).value;
      if (!value || typeof value !== 'object') continue;
      const valObj = value as Record<string, unknown>;

      // 1. Auto-discover contacts[]
      if (Array.isArray(valObj.contacts)) {
        for (const rawContact of valObj.contacts) {
          if (!rawContact || typeof rawContact !== 'object') continue;
          const contactObj = rawContact as {
            wa_id?: unknown;
            profile?: { name?: unknown };
          };
          const rawWaId = typeof contactObj.wa_id === 'string' ? contactObj.wa_id : '';
          const normalized = normalizeWhatsAppNumber(rawWaId);
          if (!normalized.valid) continue;
          const profileName =
            typeof contactObj.profile?.name === 'string'
              ? contactObj.profile.name.trim().slice(0, 120)
              : '';
          result.contacts.push({
            waId: normalized.waId,
            phoneE164: normalized.phoneE164,
            profileName,
          });
        }
      }

      // 2. Parse inbound messages[]
      if (Array.isArray(valObj.messages)) {
        for (const rawMsg of valObj.messages) {
          if (!rawMsg || typeof rawMsg !== 'object') continue;
          const msgObj = rawMsg as Record<string, unknown>;
          const metaMessageId = typeof msgObj.id === 'string' ? msgObj.id.trim() : '';
          const rawFrom = typeof msgObj.from === 'string' ? msgObj.from : '';
          const normalized = normalizeWhatsAppNumber(rawFrom);
          if (!metaMessageId || !normalized.valid) continue;

          const { body, messageType } = extractInboundMessageBody(msgObj);
          if (!body) continue;

          result.messages.push({
            metaMessageId,
            waId: normalized.waId,
            phoneE164: normalized.phoneE164,
            body,
            messageType,
            timestampIso: unixSecondsToIso(msgObj.timestamp),
          });
        }
      }

      // 3. Parse delivery statuses[]
      if (Array.isArray(valObj.statuses)) {
        for (const rawStatus of valObj.statuses) {
          if (!rawStatus || typeof rawStatus !== 'object') continue;
          const statusObj = rawStatus as {
            id?: unknown;
            recipient_id?: unknown;
            status?: unknown;
            timestamp?: unknown;
            errors?: Array<{ code?: unknown; title?: unknown; message?: unknown }>;
          };
          const metaMessageId = typeof statusObj.id === 'string' ? statusObj.id.trim() : '';
          const statusRaw =
            typeof statusObj.status === 'string' ? statusObj.status.trim().toLowerCase() : '';
          if (
            !metaMessageId ||
            (statusRaw !== 'sent' &&
              statusRaw !== 'delivered' &&
              statusRaw !== 'read' &&
              statusRaw !== 'failed')
          ) {
            continue;
          }

          const recipientRaw =
            typeof statusObj.recipient_id === 'string' ? statusObj.recipient_id : '';
          const normRecipient = normalizeWhatsAppNumber(recipientRaw);
          const firstErr = Array.isArray(statusObj.errors) ? statusObj.errors[0] : undefined;
          const errorCode = typeof firstErr?.code === 'number' ? firstErr.code : undefined;
          const errorMessage =
            (typeof firstErr?.message === 'string' && firstErr.message.trim()) ||
            (typeof firstErr?.title === 'string' && firstErr.title.trim()) ||
            undefined;

          result.statuses.push({
            metaMessageId,
            recipientWaId: normRecipient.valid ? normRecipient.waId : recipientRaw.replace(/\D/g, ''),
            status: statusRaw,
            timestampIso: unixSecondsToIso(statusObj.timestamp),
            errorCode,
            errorMessage,
          });
        }
      }
    }
  }

  return result;
}

const DELIVERY_RANK: Record<WhatsAppDeliveryState, number> = {
  received: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
};

/**
 * Isolated JSON-backed store for WhatsApp contacts & threads.
 * Starts completely empty — zero hardcoded or fake contacts/messages.
 */
export class WhatsAppSyncStore {
  private readonly filePath: string | null;
  private data: WhatsAppStoreSchema;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(storeFilePath?: string) {
    if (storeFilePath === ':memory:') {
      this.filePath = null;
      this.data = createEmptyWhatsAppStore();
      return;
    }
    this.filePath = storeFilePath || path.resolve(process.cwd(), 'data', 'whatsapp-sync.json');
    this.data = this.loadSync();
  }

  private loadSync(): WhatsAppStoreSchema {
    if (!this.filePath) return createEmptyWhatsAppStore();
    try {
      if (!fs.existsSync(this.filePath)) return createEmptyWhatsAppStore();
      const raw = fs.readFileSync(this.filePath, 'utf8').trim();
      if (!raw) return createEmptyWhatsAppStore();
      const parsed = JSON.parse(raw) as Partial<WhatsAppStoreSchema>;
      return {
        contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      };
    } catch (err) {
      console.warn(
        `[BriefReady WhatsApp Store] Unable to load store (${
          err instanceof Error ? err.message : String(err)
        }). Starting empty.`
      );
      return createEmptyWhatsAppStore();
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    const targetPath = this.filePath;
    const serialized = JSON.stringify(this.data, null, 2);
    this.writeQueue = this.writeQueue
      .then(async () => {
        await fsPromises.mkdir(path.dirname(targetPath), { recursive: true });
        const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
        await fsPromises.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
        await fsPromises.rename(tmpPath, targetPath);
      })
      .catch((err) => {
        console.error(
          '[BriefReady WhatsApp Store] Persist error:',
          err instanceof Error ? err.message : String(err)
        );
      });
  }

  async flush(): Promise<void> {
    await this.writeQueue;
  }

  upsertContact(params: {
    waId: string;
    phoneE164: string;
    profileName?: string;
    ownerUserId?: string | null;
    linkedBriefId?: string | null;
    lastMessageAt?: string | null;
    lastMessagePreview?: string;
    incrementUnread?: boolean;
  }): WhatsAppContactRecord {
    const now = new Date().toISOString();
    const existing = this.data.contacts.find((c) => c.waId === params.waId);

    if (existing) {
      if (params.profileName && params.profileName.trim()) {
        existing.profileName = params.profileName.trim().slice(0, 120);
      }
      if (params.ownerUserId && !existing.ownerUserId) {
        existing.ownerUserId = params.ownerUserId;
      }
      if (params.linkedBriefId !== undefined) {
        existing.linkedBriefId = params.linkedBriefId || null;
        existing.linkedBriefCode = params.linkedBriefId
          ? getBriefTrackingCode(params.linkedBriefId)
          : null;
      }
      if (params.lastMessageAt) {
        existing.lastMessageAt = params.lastMessageAt;
      }
      if (params.lastMessagePreview !== undefined) {
        existing.lastMessagePreview = params.lastMessagePreview.slice(0, 180);
      }
      if (params.incrementUnread) {
        existing.unreadCount = (existing.unreadCount || 0) + 1;
      }
      existing.updatedAt = now;
      this.persist();
      return cloneJson(existing);
    }

    const created: WhatsAppContactRecord = {
      waId: params.waId,
      phoneE164: params.phoneE164,
      profileName: (params.profileName || '').trim().slice(0, 120),
      ownerUserId: params.ownerUserId ?? null,
      linkedBriefId: params.linkedBriefId ?? null,
      linkedBriefCode: params.linkedBriefId ? getBriefTrackingCode(params.linkedBriefId) : null,
      lastMessageAt: params.lastMessageAt ?? null,
      lastMessagePreview: (params.lastMessagePreview ?? '').slice(0, 180),
      unreadCount: params.incrementUnread ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    };

    this.data.contacts.push(created);
    this.persist();
    return cloneJson(created);
  }

  getContactByWaId(waId: string): WhatsAppContactRecord | null {
    const found = this.data.contacts.find((c) => c.waId === waId);
    return found ? cloneJson(found) : null;
  }

  markContactRead(waId: string, userId: string): WhatsAppContactRecord | null {
    const found = this.data.contacts.find(
      (c) => c.waId === waId && (c.ownerUserId === null || c.ownerUserId === userId)
    );
    if (!found) return null;
    if (found.unreadCount > 0) {
      found.unreadCount = 0;
      found.updatedAt = new Date().toISOString();
      this.persist();
    }
    return cloneJson(found);
  }

  linkContactToBrief(
    waId: string,
    userId: string,
    briefId: string | null
  ): WhatsAppContactRecord | null {
    const found = this.data.contacts.find(
      (c) => c.waId === waId && (c.ownerUserId === null || c.ownerUserId === userId)
    );
    if (!found) return null;
    found.ownerUserId = found.ownerUserId ?? userId;
    found.linkedBriefId = briefId;
    found.linkedBriefCode = briefId ? getBriefTrackingCode(briefId) : null;
    found.updatedAt = new Date().toISOString();
    this.persist();
    return cloneJson(found);
  }

  hasMessageByMetaId(metaMessageId: string): boolean {
    if (!metaMessageId) return false;
    return this.data.messages.some((m) => m.metaMessageId === metaMessageId);
  }

  appendMessage(params: {
    metaMessageId: string;
    waId: string;
    phoneE164: string;
    ownerUserId?: string | null;
    direction: 'inbound' | 'outbound';
    body: string;
    messageType?: string;
    status: WhatsAppDeliveryState;
    errorCode?: number;
    errorMessage?: string;
    linkedBriefId?: string | null;
    timestamp?: string;
  }): { created: boolean; message: WhatsAppMessageRecord } {
    if (params.metaMessageId) {
      const existing = this.data.messages.find((m) => m.metaMessageId === params.metaMessageId);
      if (existing) {
        return { created: false, message: cloneJson(existing) };
      }
    }

    const now = new Date().toISOString();
    const ts = params.timestamp || now;
    const record: WhatsAppMessageRecord = {
      id: crypto.randomUUID(),
      metaMessageId: params.metaMessageId || `local-${crypto.randomUUID()}`,
      waId: params.waId,
      phoneE164: params.phoneE164,
      ownerUserId: params.ownerUserId ?? null,
      direction: params.direction,
      body: params.body,
      messageType: params.messageType || 'text',
      status: params.status,
      errorCode: params.errorCode,
      errorMessage: params.errorMessage,
      linkedBriefId: params.linkedBriefId ?? null,
      autoSyncedBriefId: null,
      autoSyncedVersion: null,
      autoSyncStatus: null,
      autoSyncNote: null,
      timestamp: ts,
      createdAt: now,
      updatedAt: now,
    };

    this.data.messages.push(record);
    this.upsertContact({
      waId: params.waId,
      phoneE164: params.phoneE164,
      ownerUserId: params.ownerUserId ?? null,
      linkedBriefId: params.linkedBriefId !== undefined ? params.linkedBriefId : undefined,
      lastMessageAt: ts,
      lastMessagePreview: params.body,
      incrementUnread: params.direction === 'inbound',
    });

    this.persist();
    return { created: true, message: cloneJson(record) };
  }

  updateMessageDeliveryStatus(params: {
    metaMessageId: string;
    status: 'sent' | 'delivered' | 'read' | 'failed';
    errorCode?: number;
    errorMessage?: string;
  }): WhatsAppMessageRecord | null {
    const msg = this.data.messages.find((m) => m.metaMessageId === params.metaMessageId);
    if (!msg) return null;

    // Never regress read -> delivered -> sent unless transitioning to failed
    if (
      params.status !== 'failed' &&
      msg.status !== 'failed' &&
      DELIVERY_RANK[params.status] < DELIVERY_RANK[msg.status]
    ) {
      return cloneJson(msg);
    }

    msg.status = params.status;
    if (params.errorCode !== undefined) msg.errorCode = params.errorCode;
    if (params.errorMessage) msg.errorMessage = params.errorMessage;
    msg.updatedAt = new Date().toISOString();
    this.persist();
    return cloneJson(msg);
  }

  markMessageAutoSynced(params: {
    messageId: string;
    briefId: string;
    version: number | null;
    status: 'synced' | 'skipped' | 'error';
    note?: string;
  }): WhatsAppMessageRecord | null {
    const msg = this.data.messages.find((m) => m.id === params.messageId);
    if (!msg) return null;
    msg.autoSyncedBriefId = params.briefId;
    msg.autoSyncedVersion = params.version;
    msg.autoSyncStatus = params.status;
    msg.autoSyncNote = params.note ?? null;
    msg.linkedBriefId = params.briefId;
    msg.updatedAt = new Date().toISOString();
    this.persist();
    return cloneJson(msg);
  }

  listThreadsForUser(userId: string): WhatsAppThreadView[] {
    const visibleContacts = this.data.contacts
      .filter((c) => c.ownerUserId === null || c.ownerUserId === userId)
      .sort((a, b) => {
        const tA = a.lastMessageAt || a.updatedAt || a.createdAt;
        const tB = b.lastMessageAt || b.updatedAt || b.createdAt;
        return tB.localeCompare(tA);
      });

    return visibleContacts.map((contact) => {
      const messages = this.data.messages
        .filter(
          (m) =>
            m.waId === contact.waId && (m.ownerUserId === null || m.ownerUserId === userId)
        )
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
        .map((m) => cloneJson(m));
      return {
        contact: cloneJson(contact),
        messages,
      };
    });
  }
}

function maskAccessToken(token: string): string {
  const trimmed = (token || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

export interface WhatsAppCloudServiceDeps {
  store?: WhatsAppSyncStore;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}

/**
 * Isolated Meta WhatsApp Cloud API (v25.0) service.
 * Holds optional in-memory runtime credentials override (for preview testing) without persisting secrets to disk.
 */
export class WhatsAppCloudService {
  readonly store: WhatsAppSyncStore;
  private readonly fetchImpl: typeof fetch;
  private readonly envSource: Record<string, string | undefined>;
  private runtimeOverride: WhatsAppRuntimeOverride = {};

  constructor(deps: WhatsAppCloudServiceDeps = {}) {
    this.store = deps.store ?? new WhatsAppSyncStore();
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.envSource = deps.env ?? process.env;
  }

  setRuntimeOverride(override: WhatsAppRuntimeOverride): void {
    const next: WhatsAppRuntimeOverride = { ...this.runtimeOverride };
    if (typeof override.accessToken === 'string' && override.accessToken.trim()) {
      next.accessToken = override.accessToken.trim();
    }
    if (typeof override.phoneNumberId === 'string' && override.phoneNumberId.trim()) {
      const cleanId = override.phoneNumberId.trim();
      if (!isValidMetaPhoneNumberId(cleanId)) {
        throw new Error('Meta Phone Number ID must contain 5 to 25 numeric digits.');
      }
      next.phoneNumberId = cleanId;
    }
    if (typeof override.verifyToken === 'string' && override.verifyToken.trim()) {
      next.verifyToken = override.verifyToken.trim();
    }
    this.runtimeOverride = next;
  }

  clearRuntimeOverride(): void {
    this.runtimeOverride = {};
  }

  resolveCredentials(perRequestOverride?: WhatsAppRuntimeOverride): {
    accessToken: string;
    phoneNumberId: string;
    verifyToken: string;
    source: 'env' | 'runtime' | 'none';
  } {
    const envToken = (this.envSource.META_WA_ACCESS_TOKEN || '').trim();
    const envPhoneId = (this.envSource.META_WA_PHONE_NUMBER_ID || '').trim();
    const envVerify = (this.envSource.META_WA_VERIFY_TOKEN || '').trim();

    const runtimeToken = (
      perRequestOverride?.accessToken ||
      this.runtimeOverride.accessToken ||
      ''
    ).trim();
    const runtimePhoneId = (
      perRequestOverride?.phoneNumberId ||
      this.runtimeOverride.phoneNumberId ||
      ''
    ).trim();
    const runtimeVerify = (
      perRequestOverride?.verifyToken ||
      this.runtimeOverride.verifyToken ||
      ''
    ).trim();

    const accessToken = runtimeToken || envToken;
    const phoneNumberId = runtimePhoneId || envPhoneId;
    const verifyToken = runtimeVerify || envVerify;

    const usingRuntime = Boolean(runtimeToken || runtimePhoneId || runtimeVerify);
    const hasCore = Boolean(accessToken && phoneNumberId);

    return {
      accessToken,
      phoneNumberId,
      verifyToken,
      source: usingRuntime ? 'runtime' : hasCore ? 'env' : 'none',
    };
  }

  getConnectionStatus(publicBaseUrl: string): WhatsAppConnectionStatus {
    const creds = this.resolveCredentials();
    const missingFields: string[] = [];
    if (!creds.accessToken) missingFields.push('META_WA_ACCESS_TOKEN');
    if (!creds.phoneNumberId) missingFields.push('META_WA_PHONE_NUMBER_ID');
    if (!creds.verifyToken) missingFields.push('META_WA_VERIFY_TOKEN');

    const normalizedBase = publicBaseUrl.replace(/\/+$/, '');
    const webhookCallbackPath = '/api/webhooks/whatsapp';
    const webhookCallbackUrl = normalizedBase
      ? `${normalizedBase}${webhookCallbackPath}`
      : webhookCallbackPath;

    return {
      connected: Boolean(creds.accessToken && isValidMetaPhoneNumberId(creds.phoneNumberId)),
      apiVersion: META_GRAPH_API_VERSION,
      source: creds.source,
      phoneNumberId: creds.phoneNumberId,
      accessTokenConfigured: Boolean(creds.accessToken),
      accessTokenPreview: maskAccessToken(creds.accessToken),
      verifyTokenConfigured: Boolean(creds.verifyToken),
      webhookCallbackPath,
      webhookCallbackUrl,
      hasRuntimeOverride: Boolean(
        this.runtimeOverride.accessToken ||
          this.runtimeOverride.phoneNumberId ||
          this.runtimeOverride.verifyToken
      ),
      missingFields,
    };
  }

  async sendClarificationText(params: {
    userId: string;
    toPhone: string;
    messageBody: string;
    briefId?: string | null;
    contactName?: string;
    runtimeOverride?: WhatsAppRuntimeOverride;
  }): Promise<MetaSendResult | MetaSendErrorResult> {
    const normalizedPhone = normalizeWhatsAppNumber(params.toPhone);
    if (!normalizedPhone.valid) {
      return {
        ok: false,
        statusCode: 400,
        code: 'INVALID_PHONE',
        error: normalizedPhone.error,
      };
    }

    const rawBody = (params.messageBody || '').trim();
    if (!rawBody) {
      return {
        ok: false,
        statusCode: 400,
        code: 'INVALID_INPUT',
        error: 'Message text cannot be empty.',
      };
    }

    const { body: taggedBody, briefCode } = formatTrackedWhatsAppMessage(rawBody, params.briefId);
    const waMeFallbackUrl = buildWaMeFallbackUrl(normalizedPhone.waId, taggedBody);

    const creds = this.resolveCredentials(params.runtimeOverride);
    if (!creds.accessToken || !creds.phoneNumberId) {
      return {
        ok: false,
        statusCode: 424,
        code: 'UNCONFIGURED',
        error:
          'Meta WhatsApp Cloud API credentials (META_WA_ACCESS_TOKEN and META_WA_PHONE_NUMBER_ID) are not configured yet.',
        waMeFallbackUrl,
      };
    }

    if (!isValidMetaPhoneNumberId(creds.phoneNumberId)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'INVALID_INPUT',
        error: 'Configured META_WA_PHONE_NUMBER_ID must be a numeric Meta Phone Number ID.',
        waMeFallbackUrl,
      };
    }

    const endpoint = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${creds.phoneNumberId}/messages`;
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: normalizedPhone.waId,
      type: 'text',
      text: {
        preview_url: false,
        body: taggedBody.slice(0, MAX_WHATSAPP_TEXT_CHARS),
      },
    };

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const responseData = (await response.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { code?: number; error_subcode?: number; message?: string; error_data?: { details?: string } };
      };

      if (!response.ok) {
        const analysis = isMetaOutside24hWindowError(responseData);
        const contact = this.store.upsertContact({
          waId: normalizedPhone.waId,
          phoneE164: normalizedPhone.phoneE164,
          profileName: params.contactName,
          ownerUserId: params.userId,
          linkedBriefId: params.briefId ?? undefined,
        });

        const { message } = this.store.appendMessage({
          metaMessageId: `failed-${crypto.randomUUID()}`,
          waId: normalizedPhone.waId,
          phoneE164: normalizedPhone.phoneE164,
          ownerUserId: params.userId,
          direction: 'outbound',
          body: taggedBody,
          status: 'failed',
          errorCode: analysis.errorCode,
          errorMessage: analysis.errorMessage,
          linkedBriefId: params.briefId ?? null,
        });

        if (analysis.isOutsideWindow) {
          return {
            ok: false,
            statusCode: 422,
            code: 'OUTSIDE_24H_WINDOW',
            error:
              'Meta WhatsApp Cloud API (Error 131047): This client has not messaged your WhatsApp Business number within the last 24 hours. Ask them to reply first or send immediately via the wa.me fallback link.',
            metaErrorCode: analysis.errorCode ?? 131047,
            waMeFallbackUrl,
            contact,
            message,
          };
        }

        return {
          ok: false,
          statusCode: response.status >= 400 && response.status < 500 ? 424 : 502,
          code: 'META_API_ERROR',
          error: `Meta Cloud API error: ${analysis.errorMessage}`,
          metaErrorCode: analysis.errorCode,
          waMeFallbackUrl,
          contact,
          message,
        };
      }

      const metaMessageId = responseData.messages?.[0]?.id || `wamid.${crypto.randomUUID()}`;
      const contact = this.store.upsertContact({
        waId: normalizedPhone.waId,
        phoneE164: normalizedPhone.phoneE164,
        profileName: params.contactName,
        ownerUserId: params.userId,
        linkedBriefId: params.briefId ?? undefined,
      });

      const { message } = this.store.appendMessage({
        metaMessageId,
        waId: normalizedPhone.waId,
        phoneE164: normalizedPhone.phoneE164,
        ownerUserId: params.userId,
        direction: 'outbound',
        body: taggedBody,
        status: 'sent',
        linkedBriefId: params.briefId ?? null,
      });

      return {
        ok: true,
        metaMessageId,
        waId: normalizedPhone.waId,
        phoneE164: normalizedPhone.phoneE164,
        taggedBody,
        briefCode,
        contact: this.store.getContactByWaId(normalizedPhone.waId) ?? contact,
        message,
      };
    } catch (err) {
      return {
        ok: false,
        statusCode: 502,
        code: 'META_API_ERROR',
        error:
          err instanceof Error
            ? `Unable to reach Meta WhatsApp Cloud API: ${err.message}`
            : 'Unable to reach Meta WhatsApp Cloud API.',
        waMeFallbackUrl,
      };
    }
  }
}

let singletonWhatsAppService: WhatsAppCloudService | null = null;

export function getWhatsAppCloudService(): WhatsAppCloudService {
  if (!singletonWhatsAppService) {
    singletonWhatsAppService = new WhatsAppCloudService();
  }
  return singletonWhatsAppService;
}

export interface RegisterWhatsAppRoutesDeps {
  db: BriefReadyDatabase;
  getBriefEngine: () => Promise<typeof import('./briefEngine.ts')>;
  sseBroker: {
    emitToUser: (userId: string, event: string, payload: unknown) => void;
    emitToAllUsers: (event: string, payload: unknown) => void;
  };
  requireAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void;
  service?: WhatsAppCloudService;
}

function resolveRequestBaseUrl(req: Request): string {
  const configured = (process.env.PUBLIC_WEBHOOK_BASE_URL || process.env.APP_URL || '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.get('X-Forwarded-Proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.get('X-Forwarded-Host') || req.get('Host') || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

/**
 * Registers all isolated Meta WhatsApp Cloud API routes on Express without modifying any Email OTP or Auth routes.
 */
export function registerWhatsAppCloudRoutes(app: Express, deps: RegisterWhatsAppRoutesDeps): void {
  const waService = deps.service ?? getWhatsAppCloudService();

  // 1. Meta Webhook Verification Challenge (GET /api/webhooks/whatsapp)
  app.get('/api/webhooks/whatsapp', (req, res) => {
    const creds = waService.resolveCredentials();
    const verified = verifyMetaWebhookChallenge({
      mode: req.query['hub.mode'],
      verifyToken: req.query['hub.verify_token'],
      challenge: req.query['hub.challenge'],
      expectedVerifyToken: creds.verifyToken,
    });

    if (!verified.ok) {
      res.status(verified.statusCode).json({ error: verified.error });
      return;
    }

    res.status(200).type('text/plain').send(verified.challenge);
  });

  // 2. Meta Live Webhook Event Receiver (POST /api/webhooks/whatsapp)
  app.post('/api/webhooks/whatsapp', async (req, res) => {
    const batch = parseMetaWebhookPayload(req.body);
    let contactsUpdated = 0;
    let newMessagesCount = 0;
    let statusesUpdated = 0;

    // a) Auto-discover / update contacts[]
    for (const c of batch.contacts) {
      waService.store.upsertContact({
        waId: c.waId,
        phoneE164: c.phoneE164,
        profileName: c.profileName,
      });
      contactsUpdated += 1;
    }

    // b) Update delivery statuses[]
    for (const st of batch.statuses) {
      const updated = waService.store.updateMessageDeliveryStatus({
        metaMessageId: st.metaMessageId,
        status: st.status,
        errorCode: st.errorCode,
        errorMessage: st.errorMessage,
      });
      if (updated) {
        statusesUpdated += 1;
      }
    }

    // c) Ingest inbound messages[] (deduplicated by message.id) and queue auto-v2 sync
    const pendingAutoSyncs: Array<{
      message: WhatsAppMessageRecord;
      brief: BriefRecord;
    }> = [];

    for (const incoming of batch.messages) {
      if (waService.store.hasMessageByMetaId(incoming.metaMessageId)) {
        continue;
      }

      const contact = waService.store.getContactByWaId(incoming.waId);

      // Match active brief via [BriefReady #BR-<shortId>] tag, linked contact briefId, or matching client WhatsApp number
      const trackingCode = extractBriefTrackingCode(incoming.body);
      let matchedBrief: BriefRecord | null = trackingCode
        ? deps.db.findBriefByTrackingCode(trackingCode)
        : null;

      if (!matchedBrief && contact?.linkedBriefId && contact.ownerUserId) {
        matchedBrief = deps.db.getBriefForUser(contact.linkedBriefId, contact.ownerUserId);
      }

      if (!matchedBrief) {
        matchedBrief = deps.db.findActiveBriefByClientWhatsApp(incoming.phoneE164);
      }

      const appended = waService.store.appendMessage({
        metaMessageId: incoming.metaMessageId,
        waId: incoming.waId,
        phoneE164: incoming.phoneE164,
        ownerUserId: matchedBrief?.userId ?? contact?.ownerUserId ?? null,
        direction: 'inbound',
        body: incoming.body,
        messageType: incoming.messageType,
        status: 'received',
        linkedBriefId: matchedBrief?.id ?? contact?.linkedBriefId ?? null,
        timestamp: incoming.timestampIso,
      });

      if (appended.created) {
        newMessagesCount += 1;
        if (matchedBrief) {
          pendingAutoSyncs.push({ message: appended.message, brief: matchedBrief });
        }
      }
    }

    // Notify connected clients immediately
    if (contactsUpdated > 0 || newMessagesCount > 0 || statusesUpdated > 0) {
      deps.sseBroker.emitToAllUsers('whatsapp:updated', {
        contactsUpdated,
        newMessagesCount,
        statusesUpdated,
      });
    }

    // Respond 200 OK promptly per Meta Webhook SLA
    res.status(200).json({
      ok: true,
      processed: {
        contacts: contactsUpdated,
        messages: newMessagesCount,
        statuses: statusesUpdated,
      },
    });

    // Background auto-upgrade matching briefs from v1 -> v2 via Gemini structured extractor + substring verifier
    for (const item of pendingAutoSyncs) {
      void (async () => {
        try {
          const latestBrief =
            deps.db.getBriefForUser(item.brief.id, item.brief.userId) ?? item.brief;
          const preprocessed = preprocessClientText(item.message.body);
          const cleanedReply = preprocessed.cleanedText.trim();
          if (cleanedReply.length < 3) {
            waService.store.markMessageAutoSynced({
              messageId: item.message.id,
              briefId: latestBrief.id,
              version: null,
              status: 'skipped',
              note: 'Reply was too short for requirement extraction.',
            });
            return;
          }

          const { reanalyzeWithClientReply } = await deps.getBriefEngine();
          const reanalysis = await reanalyzeWithClientReply({
            cleanedOriginalText: latestBrief.session.cleanedOriginalText,
            previousReplies: latestBrief.session.clientReplies.map((r) => r.cleanedText),
            newReplyText: cleanedReply,
            currentAuditItems: latestBrief.session.auditItems,
            currentBriefSections: latestBrief.session.briefSections,
            prevSession: latestBrief.session,
          });

          if (reanalysis.isValidReply === false) {
            waService.store.markMessageAutoSynced({
              messageId: item.message.id,
              briefId: latestBrief.id,
              version: null,
              status: 'skipped',
              note: reanalysis.validationMessage || 'Message did not contain project updates.',
            });
            return;
          }

          const merged: BriefSessionState = mergeReanalysisResult(
            latestBrief.session,
            item.message.body,
            cleanedReply,
            preprocessed.strippedFooter,
            reanalysis
          );

          const updatedRecord = deps.db.updateBriefForUser(
            latestBrief.id,
            latestBrief.userId,
            merged
          );

          if (updatedRecord) {
            const latestHistory = updatedRecord.session.versionHistory[0];
            deps.db.recordBriefVersion({
              briefId: updatedRecord.id,
              userId: latestBrief.userId,
              version: updatedRecord.session.version,
              replyText: cleanedReply,
              diff: latestHistory?.changes ?? [],
              session: updatedRecord.session,
            });

            waService.store.markMessageAutoSynced({
              messageId: item.message.id,
              briefId: updatedRecord.id,
              version: updatedRecord.session.version,
              status: 'synced',
              note: `Auto-upgraded brief to v${updatedRecord.session.version}`,
            });

            deps.sseBroker.emitToUser(latestBrief.userId, 'brief:updated', {
              briefId: updatedRecord.id,
              session: updatedRecord.session,
              channel: 'whatsapp',
              sender: item.message.phoneE164,
            });
            deps.sseBroker.emitToUser(latestBrief.userId, 'whatsapp:updated', {
              briefId: updatedRecord.id,
              autoSyncedVersion: updatedRecord.session.version,
            });
          }
        } catch (err) {
          console.error('[BriefReady WhatsApp Auto-Sync v2 Error]', err);
          waService.store.markMessageAutoSynced({
            messageId: item.message.id,
            briefId: item.brief.id,
            version: null,
            status: 'error',
            note: err instanceof Error ? err.message : 'Auto-sync failed',
          });
        }
      })();
    }
  });

  // 3. Connection Status (GET /api/whatsapp/status)
  app.get('/api/whatsapp/status', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    const baseUrl = resolveRequestBaseUrl(req);
    res.json({ status: waService.getConnectionStatus(baseUrl) });
  });

  // 4. Optional Runtime Override Settings (POST /api/whatsapp/config & DELETE /api/whatsapp/config)
  app.post('/api/whatsapp/config', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const accessToken =
        typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : undefined;
      const phoneNumberId =
        typeof req.body?.phoneNumberId === 'string' ? req.body.phoneNumberId.trim() : undefined;
      const verifyToken =
        typeof req.body?.verifyToken === 'string' ? req.body.verifyToken.trim() : undefined;

      waService.setRuntimeOverride({ accessToken, phoneNumberId, verifyToken });
      const baseUrl = resolveRequestBaseUrl(req);
      res.json({ ok: true, status: waService.getConnectionStatus(baseUrl) });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid WhatsApp API connection settings.',
      });
    }
  });

  app.delete('/api/whatsapp/config', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    waService.clearRuntimeOverride();
    const baseUrl = resolveRequestBaseUrl(req);
    res.json({ ok: true, status: waService.getConnectionStatus(baseUrl) });
  });

  // 5. Auto-Fetched Contacts & Threads Poll Endpoint (GET /api/whatsapp/threads)
  app.get('/api/whatsapp/threads', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    const baseUrl = resolveRequestBaseUrl(req);
    const threads = waService.store.listThreadsForUser(req.authUser!.id);
    res.json({
      status: waService.getConnectionStatus(baseUrl),
      threads,
      syncedAt: new Date().toISOString(),
    });
  });

  // 6. Connect New Real Client Number (POST /api/whatsapp/contacts)
  app.post('/api/whatsapp/contacts', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const countryDialCode =
      typeof req.body?.countryDialCode === 'string' ? req.body.countryDialCode : undefined;
    const contactName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const briefId = typeof req.body?.briefId === 'string' && req.body.briefId.trim()
      ? req.body.briefId.trim()
      : null;

    const normalized = normalizeWhatsAppNumber(rawPhone, countryDialCode);
    if (!normalized.valid) {
      res.status(400).json({ error: normalized.error });
      return;
    }

    if (briefId) {
      const brief = deps.db.getBriefForUser(briefId, req.authUser!.id);
      if (!brief) {
        res.status(404).json({ error: 'Selected brief was not found.' });
        return;
      }
      if (brief.session.clientWhatsapp !== normalized.phoneE164) {
        deps.db.updateBriefForUser(brief.id, req.authUser!.id, {
          ...brief.session,
          clientWhatsapp: normalized.phoneE164,
          clientName: brief.session.clientName || contactName,
        });
      }
    }

    const contact = waService.store.upsertContact({
      waId: normalized.waId,
      phoneE164: normalized.phoneE164,
      profileName: contactName,
      ownerUserId: req.authUser!.id,
      linkedBriefId: briefId,
    });

    res.status(201).json({ contact });
  });

  // 7. Link/Unlink Brief or Mark Read on a WhatsApp Contact (PATCH /api/whatsapp/contacts/:waId)
  app.patch('/api/whatsapp/contacts/:waId', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    const waId = (req.params.waId || '').replace(/\D/g, '');
    if (!WA_DIGITS_REGEX.test(waId)) {
      res.status(400).json({ error: 'Invalid WhatsApp contact ID.' });
      return;
    }

    let updated: WhatsAppContactRecord | null = null;
    if (req.body?.markRead === true) {
      updated = waService.store.markContactRead(waId, req.authUser!.id);
    }

    if ('linkedBriefId' in (req.body ?? {})) {
      const nextBriefId =
        typeof req.body.linkedBriefId === 'string' && req.body.linkedBriefId.trim()
          ? req.body.linkedBriefId.trim()
          : null;
      if (nextBriefId) {
        const brief = deps.db.getBriefForUser(nextBriefId, req.authUser!.id);
        if (!brief) {
          res.status(404).json({ error: 'Brief not found.' });
          return;
        }
        deps.db.updateBriefForUser(brief.id, req.authUser!.id, {
          ...brief.session,
          clientWhatsapp: `+${waId}`,
        });
      }
      updated = waService.store.linkContactToBrief(waId, req.authUser!.id, nextBriefId);
    }

    if (!updated) {
      res.status(404).json({ error: 'WhatsApp contact not found.' });
      return;
    }

    res.json({ contact: updated });
  });

  // 8. Dispatch Prioritized Clarification Questions via Meta Cloud API v25.0 (POST /api/whatsapp/send)
  app.post('/api/whatsapp/send', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const toPhone =
      typeof req.body?.to === 'string'
        ? req.body.to
        : typeof req.body?.phone === 'string'
        ? req.body.phone
        : '';
    const messageBody =
      typeof req.body?.message === 'string'
        ? req.body.message
        : typeof req.body?.body === 'string'
        ? req.body.body
        : '';
    const briefId =
      typeof req.body?.briefId === 'string' && req.body.briefId.trim()
        ? req.body.briefId.trim()
        : null;
    const contactName =
      typeof req.body?.contactName === 'string' ? req.body.contactName.trim() : undefined;

    if (briefId) {
      const brief = deps.db.getBriefForUser(briefId, req.authUser!.id);
      if (!brief) {
        res.status(404).json({ error: 'Target brief not found.' });
        return;
      }
      const norm = normalizeWhatsAppNumber(toPhone);
      if (norm.valid && brief.session.clientWhatsapp !== norm.phoneE164) {
        deps.db.updateBriefForUser(brief.id, req.authUser!.id, {
          ...brief.session,
          clientWhatsapp: norm.phoneE164,
        });
      }
    }

    const result = await waService.sendClarificationText({
      userId: req.authUser!.id,
      toPhone,
      messageBody,
      briefId,
      contactName,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({
        error: result.error,
        code: result.code,
        metaErrorCode: result.metaErrorCode,
        waMeFallbackUrl: result.waMeFallbackUrl,
        contact: result.contact,
        message: result.message,
      });
      return;
    }

    res.json({
      ok: true,
      metaMessageId: result.metaMessageId,
      briefCode: result.briefCode,
      contact: result.contact,
      message: result.message,
    });
  });
}
