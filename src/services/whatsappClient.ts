export type WhatsAppDeliveryState = 'sent' | 'delivered' | 'read' | 'failed' | 'received';

export interface WhatsAppContactRecord {
  waId: string;
  phoneE164: string;
  profileName: string;
  ownerUserId: string | null;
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
  metaMessageId: string;
  waId: string;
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

export interface WhatsAppThreadsResponse {
  status: WhatsAppConnectionStatus;
  threads: WhatsAppThreadView[];
  syncedAt: string;
}

export interface WhatsAppSendResponse {
  ok: true;
  metaMessageId: string;
  briefCode: string | null;
  contact: WhatsAppContactRecord;
  message: WhatsAppMessageRecord;
}

export class WhatsAppClientError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly metaErrorCode?: number;
  readonly waMeFallbackUrl?: string;

  constructor(params: {
    message: string;
    statusCode: number;
    code?: string;
    metaErrorCode?: number;
    waMeFallbackUrl?: string;
  }) {
    super(params.message);
    this.name = 'WhatsAppClientError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.metaErrorCode = params.metaErrorCode;
    this.waMeFallbackUrl = params.waMeFallbackUrl;
  }
}

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

async function parseJsonSafe<T>(resp: Response): Promise<T | null> {
  try {
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchWhatsAppThreads(): Promise<WhatsAppThreadsResponse> {
  const resp = await fetch('/api/whatsapp/threads', {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  const data = await parseJsonSafe<WhatsAppThreadsResponse & { error?: string }>(resp);
  if (!resp.ok || !data) {
    throw new WhatsAppClientError({
      message: data?.error || 'Unable to load WhatsApp threads.',
      statusCode: resp.status,
    });
  }
  return data;
}

export async function saveWhatsAppRuntimeConfig(payload: {
  phoneNumberId?: string;
  accessToken?: string;
  verifyToken?: string;
}): Promise<WhatsAppConnectionStatus> {
  const resp = await fetch('/api/whatsapp/config', {
    method: 'POST',
    credentials: 'include',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<{ status?: WhatsAppConnectionStatus; error?: string }>(resp);
  if (!resp.ok || !data?.status) {
    throw new WhatsAppClientError({
      message: data?.error || 'Unable to update WhatsApp API connection settings.',
      statusCode: resp.status,
    });
  }
  return data.status;
}

export async function clearWhatsAppRuntimeConfig(): Promise<WhatsAppConnectionStatus> {
  const resp = await fetch('/api/whatsapp/config', {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const data = await parseJsonSafe<{ status?: WhatsAppConnectionStatus; error?: string }>(resp);
  if (!resp.ok || !data?.status) {
    throw new WhatsAppClientError({
      message: data?.error || 'Unable to clear runtime WhatsApp override.',
      statusCode: resp.status,
    });
  }
  return data.status;
}

export async function connectWhatsAppContact(payload: {
  phone: string;
  countryDialCode?: string;
  name?: string;
  briefId?: string | null;
}): Promise<WhatsAppContactRecord> {
  const resp = await fetch('/api/whatsapp/contacts', {
    method: 'POST',
    credentials: 'include',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<{ contact?: WhatsAppContactRecord; error?: string }>(resp);
  if (!resp.ok || !data?.contact) {
    throw new WhatsAppClientError({
      message: data?.error || 'Unable to add client WhatsApp number.',
      statusCode: resp.status,
    });
  }
  return data.contact;
}

export async function updateWhatsAppContact(
  waId: string,
  patch: { linkedBriefId?: string | null; markRead?: boolean }
): Promise<WhatsAppContactRecord> {
  const resp = await fetch(`/api/whatsapp/contacts/${encodeURIComponent(waId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: JSON_HEADERS,
    body: JSON.stringify(patch),
  });
  const data = await parseJsonSafe<{ contact?: WhatsAppContactRecord; error?: string }>(resp);
  if (!resp.ok || !data?.contact) {
    throw new WhatsAppClientError({
      message: data?.error || 'Unable to update WhatsApp contact.',
      statusCode: resp.status,
    });
  }
  return data.contact;
}

export async function sendWhatsAppClarifications(payload: {
  to: string;
  message: string;
  briefId?: string | null;
  contactName?: string;
}): Promise<WhatsAppSendResponse> {
  const resp = await fetch('/api/whatsapp/send', {
    method: 'POST',
    credentials: 'include',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<
    WhatsAppSendResponse & {
      error?: string;
      code?: string;
      metaErrorCode?: number;
      waMeFallbackUrl?: string;
    }
  >(resp);
  if (!resp.ok || !data || !data.ok) {
    throw new WhatsAppClientError({
      message: data?.error || 'Failed to dispatch WhatsApp message.',
      statusCode: resp.status,
      code: data?.code,
      metaErrorCode: data?.metaErrorCode,
      waMeFallbackUrl: data?.waMeFallbackUrl,
    });
  }
  return data;
}

export function buildClientWaMeLink(phoneDigitsOrE164: string, messageText: string): string {
  const digits = phoneDigitsOrE164.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(messageText.trim())}`;
}
