import crypto from 'crypto';
import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import type {
  BriefSessionState,
  BriefSummary,
  BriefVersionRecord,
  ChangeAuditEntry,
  CommunicationChannel,
  CommunicationDirection,
  CommunicationMessage,
  DeliveryStatus,
  InboxMessage,
  UserProfile,
} from '../src/types/brief.ts';
import {
  computeMlIntelligenceReport,
  computeReadinessScore,
  sanitizeSessionFromStorage,
} from '../src/utils/briefLogic.ts';
import {
  extractBriefTrackingCode,
  getBriefTrackingCode,
  normalizeEmail,
  normalizePhoneToE164,
} from '../src/utils/contactValidation.ts';
import {
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MS,
  type OtpChannel,
  hashOtpCode,
  timingSafeEqualHex,
} from '../src/server/otp.ts';

export interface OtpVerificationResult {
  approved: boolean;
  reason?: 'not_found' | 'expired' | 'max_attempts' | 'invalid';
  remainingAttempts?: number;
}

export interface BriefRecord {
  id: string;
  userId: string;
  session: BriefSessionState;
  createdAt: string;
  updatedAt: string;
}

interface StoredBriefRow {
  id: string;
  userId: string;
  briefCode: string;
  projectTitle: string;
  version: number;
  clientName: string;
  clientWhatsapp: string;
  clientEmail: string;
  session: BriefSessionState;
  createdAt: string;
  updatedAt: string;
}

interface StoredInboxRow extends InboxMessage {
  userId: string | null;
}

interface StoredOtpChallenge {
  channel: OtpChannel;
  target: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  verifiedAt: number | null;
  createdAt: string;
}

interface JsonDatabaseSchema {
  users: UserProfile[];
  briefs: StoredBriefRow[];
  briefVersions: BriefVersionRecord[];
  messages: CommunicationMessage[];
  inboxMessages: StoredInboxRow[];
  otpChallenges: StoredOtpChallenge[];
}

function createEmptyStore(): JsonDatabaseSchema {
  return {
    users: [],
    briefs: [],
    briefVersions: [],
    messages: [],
    inboxMessages: [],
    otpChallenges: [],
  };
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class BriefReadyDatabase {
  private readonly filePath: string | null;
  private store: JsonDatabaseSchema;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dbFilePath?: string) {
    if (dbFilePath === ':memory:') {
      this.filePath = null;
      this.store = createEmptyStore();
      return;
    }

    this.filePath = dbFilePath || path.resolve(process.cwd(), 'data', 'briefready.json');
    this.store = this.loadInitialSync();
  }

  private loadInitialSync(): JsonDatabaseSchema {
    if (!this.filePath) {
      return createEmptyStore();
    }
    try {
      if (!fs.existsSync(this.filePath)) {
        return createEmptyStore();
      }
      const raw = fs.readFileSync(this.filePath, 'utf8').trim();
      if (!raw) {
        return createEmptyStore();
      }
      const parsed = JSON.parse(raw) as Partial<JsonDatabaseSchema>;
      const store: JsonDatabaseSchema = {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        briefs: Array.isArray(parsed.briefs) ? parsed.briefs : [],
        briefVersions: Array.isArray(parsed.briefVersions) ? parsed.briefVersions : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        inboxMessages: Array.isArray(parsed.inboxMessages) ? parsed.inboxMessages : [],
        otpChallenges: Array.isArray(parsed.otpChallenges) ? parsed.otpChallenges : [],
      };

      for (const brief of store.briefs) {
        if (!brief.briefCode) {
          brief.briefCode = getBriefTrackingCode(brief.id);
        }
      }
      return store;
    } catch (err) {
      console.warn(
        `[BriefReady DB] Could not load JSON store at "${this.filePath}" (${
          err instanceof Error ? err.message : String(err)
        }). Starting with clean in-memory state.`
      );
      return createEmptyStore();
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    const targetPath = this.filePath;
    const snapshot = JSON.stringify(this.store, null, 2);

    this.writeQueue = this.writeQueue
      .then(async () => {
        const dir = path.dirname(targetPath);
        await fsPromises.mkdir(dir, { recursive: true });
        const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
        await fsPromises.writeFile(tmpPath, snapshot, { encoding: 'utf8', mode: 0o600 });
        await fsPromises.rename(tmpPath, targetPath);
      })
      .catch((err) => {
        console.error(
          `[BriefReady DB] Failed to persist JSON store to "${targetPath}":`,
          err instanceof Error ? err.message : String(err)
        );
      });
  }

  async flush(): Promise<void> {
    await this.writeQueue;
  }

  close(): void {
    // No native handles to close.
  }

  // ==================== USERS ====================

  findUserById(id: string): UserProfile | null {
    const found = this.store.users.find((u) => u.id === id);
    return found ? { ...found } : null;
  }

  findUserByFirebaseUid(uid: string): UserProfile | null {
    const found = this.store.users.find((u) => u.firebaseUid === uid);
    return found ? { ...found } : null;
  }

  findUserByEmail(email: string): UserProfile | null {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const found = this.store.users.find(
      (u) => u.email && normalizeEmail(u.email) === normalized
    );
    return found ? { ...found } : null;
  }

  findUserByMobile(phone: string): UserProfile | null {
    const normalized = normalizePhoneToE164(phone);
    if (!normalized) return null;
    const found = this.store.users.find(
      (u) =>
        (u.mobileNumber && normalizePhoneToE164(u.mobileNumber) === normalized) ||
        (u.whatsappNumber && normalizePhoneToE164(u.whatsappNumber) === normalized)
    );
    return found ? { ...found } : null;
  }

  findUserByWhatsApp(whatsappNumber: string): UserProfile | null {
    return this.findUserByMobile(whatsappNumber);
  }

  findUserByIdentifier(identifier: string): UserProfile | null {
    const trimmed = identifier.trim();
    if (trimmed.includes('@')) {
      return this.findUserByEmail(trimmed);
    }
    return this.findUserByMobile(trimmed);
  }

  createVerifiedUser(params: {
    fullName: string;
    email?: string;
    mobileNumber?: string;
    whatsappNumber?: string;
    authProvider?: 'google' | 'otp';
    firebaseUid?: string;
    emailVerified?: boolean;
    mobileVerified?: boolean;
  }): UserProfile {
    const email = params.email ? normalizeEmail(params.email) : '';
    const rawMobile = params.mobileNumber || params.whatsappNumber || '';
    const mobileNumber = rawMobile ? normalizePhoneToE164(rawMobile) : '';

    if (!email && !mobileNumber) {
      throw new Error('Either email or mobile number is required to create an account.');
    }

    if (email && this.store.users.some((u) => u.email && normalizeEmail(u.email) === email)) {
      throw new Error('UNIQUE constraint failed: users.email');
    }

    if (
      mobileNumber &&
      this.store.users.some(
        (u) =>
          (u.mobileNumber && normalizePhoneToE164(u.mobileNumber) === mobileNumber) ||
          (u.whatsappNumber && normalizePhoneToE164(u.whatsappNumber) === mobileNumber)
      )
    ) {
      throw new Error('UNIQUE constraint failed: users.mobileNumber');
    }

    const now = new Date().toISOString();
    const user: UserProfile = {
      id: params.firebaseUid || crypto.randomUUID(),
      fullName: params.fullName.trim(),
      email,
      mobileNumber,
      whatsappNumber: mobileNumber,
      emailVerified: params.emailVerified ?? Boolean(email),
      mobileVerified: params.mobileVerified ?? Boolean(mobileNumber),
      whatsappVerified: params.mobileVerified ?? Boolean(mobileNumber),
      authProvider: params.authProvider ?? 'otp',
      firebaseUid: params.firebaseUid,
      themePreference: 'light',
      createdAt: now,
      updatedAt: now,
    };

    this.store.users.push(user);
    this.persist();
    return { ...user };
  }

  upsertGoogleUser(params: {
    firebaseUid: string;
    fullName: string;
    email: string;
    emailVerified: boolean;
  }): UserProfile {
    const normalizedEmail = normalizeEmail(params.email);
    const byUid = this.store.users.find((u) => u.firebaseUid === params.firebaseUid || u.id === params.firebaseUid);
    if (byUid) {
      byUid.email = normalizedEmail;
      byUid.emailVerified = byUid.emailVerified || params.emailVerified;
      byUid.authProvider = 'google';
      byUid.firebaseUid = params.firebaseUid;
      if (!byUid.fullName && params.fullName) {
        byUid.fullName = params.fullName;
      }
      byUid.updatedAt = new Date().toISOString();
      this.persist();
      return { ...byUid };
    }

    const byEmail = this.store.users.find((u) => u.email && normalizeEmail(u.email) === normalizedEmail);
    if (byEmail) {
      byEmail.firebaseUid = params.firebaseUid;
      byEmail.emailVerified = byEmail.emailVerified || params.emailVerified;
      byEmail.authProvider = 'google';
      byEmail.updatedAt = new Date().toISOString();
      this.persist();
      return { ...byEmail };
    }

    return this.createVerifiedUser({
      fullName: params.fullName,
      email: normalizedEmail,
      authProvider: 'google',
      firebaseUid: params.firebaseUid,
      emailVerified: params.emailVerified,
    });
  }

  updateUserProfile(
    userId: string,
    patch: Partial<{
      fullName: string;
      email: string;
      mobileNumber: string;
      emailVerified: boolean;
      mobileVerified: boolean;
      themePreference: 'light' | 'dark';
    }>
  ): UserProfile | null {
    const user = this.store.users.find((u) => u.id === userId);
    if (!user) return null;

    if (patch.email !== undefined) {
      const normalized = normalizeEmail(patch.email);
      if (
        normalized &&
        this.store.users.some(
          (u) => u.id !== userId && u.email && normalizeEmail(u.email) === normalized
        )
      ) {
        throw new Error('Email address is already linked to another account.');
      }
      user.email = normalized;
    }

    if (patch.mobileNumber !== undefined) {
      const normalized = patch.mobileNumber ? normalizePhoneToE164(patch.mobileNumber) : '';
      if (
        normalized &&
        this.store.users.some(
          (u) =>
            u.id !== userId &&
            ((u.mobileNumber && normalizePhoneToE164(u.mobileNumber) === normalized) ||
              (u.whatsappNumber && normalizePhoneToE164(u.whatsappNumber) === normalized))
        )
      ) {
        throw new Error('Mobile number is already linked to another account.');
      }
      user.mobileNumber = normalized;
      user.whatsappNumber = normalized;
    }

    if (patch.fullName !== undefined && patch.fullName.trim().length >= 2) {
      user.fullName = patch.fullName.trim();
    }
    if (patch.emailVerified !== undefined) {
      user.emailVerified = patch.emailVerified;
    }
    if (patch.mobileVerified !== undefined) {
      user.mobileVerified = patch.mobileVerified;
      user.whatsappVerified = patch.mobileVerified;
    }
    if (patch.themePreference !== undefined) {
      user.themePreference = patch.themePreference;
    }

    user.updatedAt = new Date().toISOString();
    this.persist();
    return { ...user };
  }

  // ==================== HASHED OTP CHALLENGES ====================

  private normalizeOtpTarget(channel: OtpChannel, target: string): string {
    return channel === 'email' ? normalizeEmail(target) : normalizePhoneToE164(target);
  }

  private findOtpIndex(channel: OtpChannel, normalizedTarget: string): number {
    return this.store.otpChallenges.findIndex(
      (c) => c.channel === channel && c.target === normalizedTarget
    );
  }

  saveOtpChallenge(params: {
    channel: OtpChannel;
    target: string;
    code: string;
    nowMs?: number;
  }): { expiresAtMs: number } {
    const normalizedTarget = this.normalizeOtpTarget(params.channel, params.target);
    const normalizedCode = String(params.code ?? '').replace(/\s+/g, '').trim();
    const nowMs = params.nowMs ?? Date.now();
    const expiresAtMs = nowMs + OTP_TTL_MS;
    const codeHash = hashOtpCode(params.channel, normalizedTarget, normalizedCode);

    const record: StoredOtpChallenge = {
      channel: params.channel,
      target: normalizedTarget,
      codeHash,
      expiresAt: expiresAtMs,
      attempts: 0,
      verifiedAt: null,
      createdAt: new Date(nowMs).toISOString(),
    };

    const idx = this.findOtpIndex(params.channel, normalizedTarget);
    if (idx >= 0) {
      this.store.otpChallenges[idx] = record;
    } else {
      this.store.otpChallenges.push(record);
    }

    this.persist();
    return { expiresAtMs };
  }

  verifyInboundWhatsAppAuthMessage(params: {
    senderE164: string;
    bodyText: string;
    nowMs?: number;
  }): { matched: boolean; reason?: 'no_challenge' | 'expired' | 'max_attempts' | 'mismatch' } {
    const normalizedPhone = normalizePhoneToE164(params.senderE164);
    if (!normalizedPhone) return { matched: false, reason: 'no_challenge' };

    const nowMs = params.nowMs ?? Date.now();
    const idx = this.findOtpIndex('whatsapp', normalizedPhone);
    const row = idx >= 0 ? this.store.otpChallenges[idx] : undefined;

    if (!row || row.verifiedAt !== null) {
      return { matched: false, reason: 'no_challenge' };
    }

    if (nowMs > row.expiresAt) {
      this.deleteOtpChallenge('whatsapp', normalizedPhone);
      return { matched: false, reason: 'expired' };
    }

    if (row.attempts >= OTP_MAX_ATTEMPTS) {
      this.deleteOtpChallenge('whatsapp', normalizedPhone);
      return { matched: false, reason: 'max_attempts' };
    }

    const candidateCodes = params.bodyText.match(/\b\d{6}\b/g) ?? [];
    if (candidateCodes.length === 0) {
      return { matched: false, reason: 'mismatch' };
    }

    for (const candidate of candidateCodes) {
      const candidateHash = hashOtpCode('whatsapp', normalizedPhone, candidate);
      if (timingSafeEqualHex(candidateHash, row.codeHash)) {
        row.verifiedAt = nowMs;
        this.persist();
        return { matched: true };
      }
    }

    const nextAttempts = row.attempts + 1;
    if (nextAttempts >= OTP_MAX_ATTEMPTS) {
      this.deleteOtpChallenge('whatsapp', normalizedPhone);
      return { matched: false, reason: 'max_attempts' };
    }

    row.attempts = nextAttempts;
    this.persist();
    return { matched: false, reason: 'mismatch' };
  }

  getWhatsAppVerificationStatus(params: {
    phone: string;
    nowMs?: number;
  }): { verified: boolean; pending: boolean; expired: boolean } {
    const normalizedPhone = normalizePhoneToE164(params.phone);
    if (!normalizedPhone) return { verified: false, pending: false, expired: false };

    const nowMs = params.nowMs ?? Date.now();
    const idx = this.findOtpIndex('whatsapp', normalizedPhone);
    const row = idx >= 0 ? this.store.otpChallenges[idx] : undefined;

    if (!row) {
      return { verified: false, pending: false, expired: false };
    }

    if (nowMs > row.expiresAt) {
      this.deleteOtpChallenge('whatsapp', normalizedPhone);
      return { verified: false, pending: false, expired: true };
    }

    if (row.verifiedAt !== null) {
      return { verified: true, pending: false, expired: false };
    }

    return { verified: false, pending: true, expired: false };
  }

  deleteOtpChallenge(channel: OtpChannel, target: string): void {
    const normalizedTarget = this.normalizeOtpTarget(channel, target);
    const prevLen = this.store.otpChallenges.length;
    this.store.otpChallenges = this.store.otpChallenges.filter(
      (c) => !(c.channel === channel && c.target === normalizedTarget)
    );
    if (this.store.otpChallenges.length !== prevLen) {
      this.persist();
    }
  }

  verifyOtpChallenge(params: {
    channel: OtpChannel;
    target: string;
    code: string;
    consumeOnMatch?: boolean;
    nowMs?: number;
  }): OtpVerificationResult {
    const normalizedTarget = this.normalizeOtpTarget(params.channel, params.target);
    const nowMs = params.nowMs ?? Date.now();
    const consumeOnMatch = params.consumeOnMatch ?? true;

    const idx = this.findOtpIndex(params.channel, normalizedTarget);
    const row = idx >= 0 ? this.store.otpChallenges[idx] : undefined;

    if (!row) {
      return { approved: false, reason: 'not_found' };
    }

    if (nowMs > row.expiresAt) {
      this.deleteOtpChallenge(params.channel, normalizedTarget);
      return { approved: false, reason: 'expired' };
    }

    if (row.attempts >= OTP_MAX_ATTEMPTS) {
      this.deleteOtpChallenge(params.channel, normalizedTarget);
      return { approved: false, reason: 'max_attempts', remainingAttempts: 0 };
    }

    const normalizedCode = String(params.code ?? '').replace(/\s+/g, '').trim();
    const candidateHash = hashOtpCode(params.channel, normalizedTarget, normalizedCode);
    const isMatch = timingSafeEqualHex(candidateHash, row.codeHash);

    if (isMatch) {
      if (consumeOnMatch) {
        this.deleteOtpChallenge(params.channel, normalizedTarget);
      }
      return { approved: true };
    }

    const nextAttempts = row.attempts + 1;
    if (nextAttempts >= OTP_MAX_ATTEMPTS) {
      this.deleteOtpChallenge(params.channel, normalizedTarget);
      return { approved: false, reason: 'max_attempts', remainingAttempts: 0 };
    }

    row.attempts = nextAttempts;
    this.persist();

    return {
      approved: false,
      reason: 'invalid',
      remainingAttempts: OTP_MAX_ATTEMPTS - nextAttempts,
    };
  }

  // ==================== BRIEFS ====================

  private toBriefRecord(row: StoredBriefRow): BriefRecord {
    const sanitized = sanitizeSessionFromStorage(row.session) ?? cloneValue(row.session);
    return {
      id: row.id,
      userId: row.userId,
      session: {
        ...sanitized,
        id: row.id,
        clientName: row.clientName ?? '',
        clientWhatsapp: row.clientWhatsapp ?? '',
        clientEmail: row.clientEmail ?? '',
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  createBrief(userId: string, session: BriefSessionState): BriefRecord {
    const id = crypto.randomUUID();
    const briefCode = getBriefTrackingCode(id);
    const now = new Date().toISOString();
    const clientName = (session.clientName ?? '').trim();
    const clientWhatsapp = session.clientWhatsapp
      ? normalizePhoneToE164(session.clientWhatsapp)
      : '';
    const clientEmail = session.clientEmail ? normalizeEmail(session.clientEmail) : '';

    const storedSession: BriefSessionState = {
      ...cloneValue(session),
      id,
      clientName,
      clientWhatsapp,
      clientEmail,
      hasUnsavedEdits: false,
    };

    const row: StoredBriefRow = {
      id,
      userId,
      briefCode,
      projectTitle: storedSession.projectTitle,
      version: storedSession.version,
      clientName,
      clientWhatsapp,
      clientEmail,
      session: storedSession,
      createdAt: now,
      updatedAt: now,
    };

    this.store.briefs.push(row);

    this.recordBriefVersion({
      briefId: id,
      userId,
      version: storedSession.version,
      replyText: '',
      diff: [],
      session: storedSession,
    });

    this.persist();
    return this.toBriefRecord(row);
  }

  recordBriefVersion(params: {
    briefId: string;
    userId: string;
    version: number;
    replyText: string;
    diff: ChangeAuditEntry[];
    session: BriefSessionState;
  }): BriefVersionRecord {
    const now = new Date().toISOString();
    const existingIdx = this.store.briefVersions.findIndex(
      (v) => v.briefId === params.briefId && v.version === params.version
    );

    const record: BriefVersionRecord = {
      id: existingIdx >= 0 ? this.store.briefVersions[existingIdx].id : crypto.randomUUID(),
      briefId: params.briefId,
      userId: params.userId,
      version: params.version,
      replyText: params.replyText ?? '',
      diff: cloneValue(params.diff ?? []),
      session: cloneValue(params.session),
      createdAt: now,
    };

    if (existingIdx >= 0) {
      this.store.briefVersions[existingIdx] = record;
    } else {
      this.store.briefVersions.push(record);
    }

    this.persist();
    return cloneValue(record);
  }

  listBriefVersions(briefId: string, userId: string): BriefVersionRecord[] {
    return this.store.briefVersions
      .filter((v) => v.briefId === briefId && v.userId === userId)
      .sort((a, b) => b.version - a.version)
      .map((v) => cloneValue(v));
  }

  listBriefSummariesForUser(userId: string): BriefSummary[] {
    return this.store.briefs
      .filter((b) => b.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((row) => {
        const auditItems = row.session?.auditItems ?? [];
        const readiness = computeReadinessScore(auditItems);
        const ml =
          row.session?.mlAnalysis ??
          computeMlIntelligenceReport({
            auditItems,
            questions: row.session?.questions ?? [],
            guardrails: row.session?.guardrails,
          });
        const status: 'high_risk' | 'partial' | 'ready' =
          readiness.riskTier === 'high'
            ? 'high_risk'
            : readiness.riskTier === 'partial'
            ? 'partial'
            : 'ready';
        return {
          id: row.id,
          projectTitle: row.projectTitle,
          version: row.version,
          clientName: row.clientName ?? '',
          clientWhatsapp: row.clientWhatsapp ?? '',
          clientEmail: row.clientEmail ?? '',
          readinessScore: readiness.score,
          ambiguityScore: ml.ambiguityScore,
          status,
          confirmedCount: readiness.confirmedCount,
          unclearCount: readiness.unclearCount,
          missingCount: readiness.missingCount,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        };
      });
  }

  getBriefForUser(briefId: string, userId: string): BriefRecord | null {
    const row = this.store.briefs.find((b) => b.id === briefId && b.userId === userId);
    return row ? this.toBriefRecord(row) : null;
  }

  renameBriefForUser(briefId: string, userId: string, nextTitle: string): BriefRecord | null {
    const idx = this.store.briefs.findIndex((b) => b.id === briefId && b.userId === userId);
    if (idx < 0) return null;
    const cleanTitle = nextTitle.trim().slice(0, 200);
    if (!cleanTitle) return null;

    const existing = this.store.briefs[idx];
    const now = new Date().toISOString();
    const updated: StoredBriefRow = {
      ...existing,
      projectTitle: cleanTitle,
      session: {
        ...existing.session,
        projectTitle: cleanTitle,
      },
      updatedAt: now,
    };
    this.store.briefs[idx] = updated;
    this.persist();
    return this.toBriefRecord(updated);
  }

  updateBriefForUser(
    briefId: string,
    userId: string,
    session: BriefSessionState
  ): BriefRecord | null {
    const idx = this.store.briefs.findIndex((b) => b.id === briefId && b.userId === userId);
    if (idx < 0) return null;

    const existing = this.store.briefs[idx];
    const now = new Date().toISOString();
    const clientName = (session.clientName ?? existing.clientName ?? '').trim();
    const clientWhatsapp =
      session.clientWhatsapp !== undefined
        ? session.clientWhatsapp.trim()
          ? normalizePhoneToE164(session.clientWhatsapp)
          : ''
        : existing.clientWhatsapp ?? '';
    const clientEmail =
      session.clientEmail !== undefined
        ? session.clientEmail.trim()
          ? normalizeEmail(session.clientEmail)
          : ''
        : existing.clientEmail ?? '';

    const storedSession: BriefSessionState = {
      ...cloneValue(session),
      id: briefId,
      clientName,
      clientWhatsapp,
      clientEmail,
      hasUnsavedEdits: false,
    };

    const updated: StoredBriefRow = {
      ...existing,
      projectTitle: storedSession.projectTitle,
      version: storedSession.version,
      clientName,
      clientWhatsapp,
      clientEmail,
      session: storedSession,
      updatedAt: now,
    };

    this.store.briefs[idx] = updated;
    this.persist();
    return this.toBriefRecord(updated);
  }

  deleteBriefForUser(briefId: string, userId: string): boolean {
    const prevLen = this.store.briefs.length;
    this.store.briefs = this.store.briefs.filter(
      (b) => !(b.id === briefId && b.userId === userId)
    );
    if (this.store.briefs.length === prevLen) {
      return false;
    }
    this.store.briefVersions = this.store.briefVersions.filter(
      (v) => !(v.briefId === briefId && v.userId === userId)
    );
    this.store.messages = this.store.messages.filter(
      (m) => !(m.briefId === briefId && m.userId === userId)
    );
    this.persist();
    return true;
  }

  findActiveBriefByClientWhatsApp(whatsappE164: string): BriefRecord | null {
    const normalized = normalizePhoneToE164(whatsappE164);
    if (!normalized) return null;
    const matches = this.store.briefs
      .filter((b) => b.clientWhatsapp === normalized)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return matches[0] ? this.toBriefRecord(matches[0]) : null;
  }

  findActiveBriefByClientEmail(email: string): BriefRecord | null {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const matches = this.store.briefs
      .filter((b) => b.clientEmail === normalized)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return matches[0] ? this.toBriefRecord(matches[0]) : null;
  }

  findBriefByTrackingCode(code: string): BriefRecord | null {
    const normalized = (code || '').trim().toUpperCase();
    if (!normalized) return null;
    const matches = this.store.briefs
      .filter((b) => (b.briefCode || getBriefTrackingCode(b.id)).toUpperCase() === normalized)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return matches[0] ? this.toBriefRecord(matches[0]) : null;
  }

  // ==================== MESSAGES (TIMELINE) ====================

  hasMessageWithProviderId(providerMessageId: string): boolean {
    if (!providerMessageId) return false;
    return this.store.messages.some((m) => m.providerMessageId === providerMessageId);
  }

  logCommunicationMessage(params: {
    briefId: string;
    userId: string;
    direction: CommunicationDirection;
    channel: CommunicationChannel;
    sender: string;
    recipient: string;
    subject?: string;
    body: string;
    status: DeliveryStatus;
    providerMessageId?: string;
    errorMessage?: string;
  }): CommunicationMessage {
    const now = new Date().toISOString();
    const record: CommunicationMessage = {
      id: crypto.randomUUID(),
      briefId: params.briefId,
      userId: params.userId,
      direction: params.direction,
      channel: params.channel,
      sender: params.sender,
      recipient: params.recipient,
      subject: params.subject ?? '',
      body: params.body,
      status: params.status,
      providerMessageId: params.providerMessageId ?? '',
      errorMessage: params.errorMessage ?? '',
      createdAt: now,
      updatedAt: now,
    };

    this.store.messages.push(record);
    this.persist();
    return { ...record };
  }

  listMessagesForBrief(briefId: string, userId: string): CommunicationMessage[] {
    return this.store.messages
      .filter((m) => m.briefId === briefId && m.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((m) => ({ ...m }));
  }

  updateMessageStatusByProviderId(
    providerMessageId: string,
    status: DeliveryStatus,
    errorMessage?: string
  ): CommunicationMessage | null {
    if (!providerMessageId) return null;
    const now = new Date().toISOString();
    let firstUpdated: CommunicationMessage | null = null;
    for (const msg of this.store.messages) {
      if (msg.providerMessageId === providerMessageId) {
        msg.status = status;
        if (errorMessage && errorMessage.trim()) {
          msg.errorMessage = errorMessage;
        }
        msg.updatedAt = now;
        if (!firstUpdated) {
          firstUpdated = { ...msg };
        }
      }
    }
    if (firstUpdated) {
      this.persist();
    }
    return firstUpdated;
  }

  // ==================== INCOMING REQUESTS INBOX ====================

  private toPublicInboxMessage(row: StoredInboxRow): InboxMessage {
    return {
      id: row.id,
      channel: row.channel,
      senderAddress: row.senderAddress,
      senderName: row.senderName ?? '',
      subject: row.subject ?? '',
      body: row.body,
      providerMessageId: row.providerMessageId ?? '',
      status: row.status,
      convertedBriefId: row.convertedBriefId ?? null,
      createdAt: row.createdAt,
    };
  }

  hasInboxWithProviderId(providerMessageId: string): boolean {
    if (!providerMessageId) return false;
    return this.store.inboxMessages.some((m) => m.providerMessageId === providerMessageId);
  }

  createInboxMessage(params: {
    userId?: string | null;
    channel: CommunicationChannel;
    senderAddress: string;
    senderName?: string;
    subject?: string;
    body: string;
    providerMessageId?: string;
  }): InboxMessage {
    const now = new Date().toISOString();
    const record: StoredInboxRow = {
      id: crypto.randomUUID(),
      userId: params.userId ?? null,
      channel: params.channel,
      senderAddress: params.senderAddress,
      senderName: params.senderName ?? '',
      subject: params.subject ?? '',
      body: params.body,
      providerMessageId: params.providerMessageId ?? '',
      status: 'unread',
      convertedBriefId: null,
      createdAt: now,
    };

    this.store.inboxMessages.push(record);
    this.persist();
    return this.toPublicInboxMessage(record);
  }

  listInboxMessagesForUser(userId: string): InboxMessage[] {
    return this.store.inboxMessages
      .filter((m) => (m.userId === null || m.userId === userId) && m.status !== 'archived')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50)
      .map((m) => this.toPublicInboxMessage(m));
  }

  getInboxMessageById(id: string, userId: string): InboxMessage | null {
    const found = this.store.inboxMessages.find(
      (m) => m.id === id && (m.userId === null || m.userId === userId)
    );
    return found ? this.toPublicInboxMessage(found) : null;
  }

  markInboxMessageConverted(id: string, userId: string, briefId: string): boolean {
    const found = this.store.inboxMessages.find(
      (m) => m.id === id && (m.userId === null || m.userId === userId)
    );
    if (!found) return false;
    found.status = 'converted';
    found.userId = userId;
    found.convertedBriefId = briefId;
    this.persist();
    return true;
  }

  archiveInboxMessage(id: string, userId: string): boolean {
    const found = this.store.inboxMessages.find(
      (m) => m.id === id && (m.userId === null || m.userId === userId)
    );
    if (!found) return false;
    found.status = 'archived';
    this.persist();
    return true;
  }

  findUnconvertedInboxEmailsForBrief(params: {
    userId: string;
    clientEmail?: string;
    briefCode: string;
  }): InboxMessage[] {
    const targetEmail = params.clientEmail ? normalizeEmail(params.clientEmail) : '';
    const targetCode = params.briefCode.trim().toUpperCase();

    return this.store.inboxMessages
      .filter(
        (m) =>
          m.channel === 'email' &&
          m.status === 'unread' &&
          (m.userId === null || m.userId === params.userId)
      )
      .map((m, idx) => ({ item: this.toPublicInboxMessage(m), idx }))
      .sort((a, b) => {
        const cmp = a.item.createdAt.localeCompare(b.item.createdAt);
        return cmp !== 0 ? cmp : a.idx - b.idx;
      })
      .map((entry) => entry.item)
      .filter((item) => {
        const extractedCode = extractBriefTrackingCode(item.subject, item.body);
        if (extractedCode && extractedCode === targetCode) {
          return true;
        }
        if (targetEmail && normalizeEmail(item.senderAddress) === targetEmail) {
          return true;
        }
        return false;
      });
  }
}

let singletonDb: BriefReadyDatabase | null = null;

export function getDb(): BriefReadyDatabase {
  if (!singletonDb) {
    singletonDb = new BriefReadyDatabase();
  }
  return singletonDb;
}
