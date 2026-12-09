import type { BriefSessionState, BriefSummary } from '../types/brief.ts';
import { computeReadinessScore } from './briefLogic.ts';

export const LOCAL_BRIEFS_STORAGE_KEY = 'briefready_saved_briefs';
const LEGACY_LOCAL_BRIEFS_KEY = 'briefready:saved-briefs:v1';

interface StoredLocalBrief {
  id: string;
  session: BriefSessionState;
  createdAt: string;
  updatedAt: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage unavailable (e.g. privacy mode / sandbox restriction)
  }
  return null;
}

function generateLocalBriefId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `local-${crypto.randomUUID()}`;
  }
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readRecords(storage?: StorageLike | null): StoredLocalBrief[] {
  const store = getBrowserStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(LOCAL_BRIEFS_STORAGE_KEY) ?? store.getItem(LEGACY_LOCAL_BRIEFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is StoredLocalBrief =>
        Boolean(r && typeof r === 'object' && typeof r.id === 'string' && r.session)
    );
  } catch {
    return [];
  }
}

function writeRecords(records: StoredLocalBrief[], storage?: StorageLike | null): void {
  const store = getBrowserStorage(storage);
  if (!store) return;
  try {
    store.setItem(LOCAL_BRIEFS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadLocalBriefs(storage?: StorageLike | null): BriefSessionState[] {
  return readRecords(storage)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((r) => ({ ...r.session, id: r.id }));
}

export function getLocalBriefById(
  id: string,
  storage?: StorageLike | null
): BriefSessionState | null {
  const found = readRecords(storage).find((r) => r.id === id);
  return found ? { ...found.session, id: found.id } : null;
}

export function saveLocalBrief(
  session: BriefSessionState,
  storage?: StorageLike | null
): BriefSessionState {
  const now = new Date().toISOString();
  const id = session.id && session.id.trim() ? session.id : generateLocalBriefId();
  const nextSession: BriefSessionState = {
    ...session,
    id,
    hasUnsavedEdits: false,
  };

  const records = readRecords(storage);
  const existingIdx = records.findIndex((r) => r.id === id);
  if (existingIdx >= 0) {
    records[existingIdx] = {
      ...records[existingIdx],
      session: nextSession,
      updatedAt: now,
    };
  } else {
    records.unshift({
      id,
      session: nextSession,
      createdAt: now,
      updatedAt: now,
    });
  }

  writeRecords(records.slice(0, 50), storage);
  return nextSession;
}

export function deleteLocalBrief(id: string, storage?: StorageLike | null): boolean {
  const records = readRecords(storage);
  const filtered = records.filter((r) => r.id !== id);
  if (filtered.length === records.length) return false;
  writeRecords(filtered, storage);
  return true;
}

export function listLocalBriefSummaries(storage?: StorageLike | null): BriefSummary[] {
  return readRecords(storage)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((rec) => {
      const readiness = computeReadinessScore(rec.session.auditItems ?? []);
      return {
        id: rec.id,
        projectTitle: rec.session.projectTitle || 'Untitled Project Brief',
        version: rec.session.version || 1,
        clientName: rec.session.clientName || '',
        clientWhatsapp: rec.session.clientWhatsapp || '',
        clientEmail: rec.session.clientEmail || '',
        readinessScore: readiness.score,
        confirmedCount: readiness.confirmedCount,
        unclearCount: readiness.unclearCount,
        missingCount: readiness.missingCount,
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt,
      };
    });
}

/**
 * Builds a clean, properly URL-encoded `mailto:` href for one-click fallback client email dispatch
 * when the user is previewing in an environment without direct SMTP/IMAP backend routing.
 */
export function buildMailtoHref(params: {
  toEmail?: string;
  subject: string;
  body: string;
}): string {
  const recipient = (params.toEmail || '').trim();
  const encodedSubject = encodeURIComponent(params.subject.trim());
  const encodedBody = encodeURIComponent(params.body.trim());
  return `mailto:${recipient}?subject=${encodedSubject}&body=${encodedBody}`;
}
