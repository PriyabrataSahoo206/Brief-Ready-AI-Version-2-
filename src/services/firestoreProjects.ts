import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type { BriefSessionState, BriefSummary, UserProfile } from '../types/brief';
import {
  computeMlIntelligenceReport,
  computeReadinessScore,
  sanitizeSessionFromStorage,
} from '../utils/briefLogic';

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function timestampToIso(ts: unknown): string {
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as Timestamp).toDate === 'function') {
    return (ts as Timestamp).toDate().toISOString();
  }
  if (typeof ts === 'string' && ts) return ts;
  return new Date().toISOString();
}

function toSafeProjectId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || `proj-${Date.now()}`;
}

export async function ensureFirestoreUserProfile(
  firebaseUser: User,
  profile?: Partial<UserProfile>
): Promise<void> {
  if (!firebaseUser.emailVerified) return;
  const userRef = doc(db, 'users', firebaseUser.uid);
  const path = `users/${firebaseUser.uid}`;
  try {
    const snap = await getDoc(userRef);
    const displayName = (
      (profile?.fullName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || '').trim() ||
      'Freelancer'
    ).slice(0, 120);
    const email = (firebaseUser.email || profile?.email || '').trim().slice(0, 254);
    const mobileNumber = (profile?.mobileNumber || '').trim().slice(0, 30);
    const themePreference = profile?.themePreference === 'dark' ? 'dark' : 'light';

    if (!snap.exists()) {
      await setDoc(userRef, {
        userId: firebaseUser.uid,
        name: displayName,
        email,
        mobileNumber,
        authProvider: 'google',
        emailVerified: true,
        themePreference,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (profile?.fullName || profile?.mobileNumber !== undefined || profile?.themePreference) {
      await updateDoc(userRef, {
        name: displayName,
        mobileNumber,
        themePreference,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listFirestoreProjects(userId: string): Promise<BriefSummary[]> {
  const path = 'projects';
  try {
    const q = query(
      collection(db, 'projects'),
      where('userId', '==', userId),
      limit(50)
    );
    const snap = await getDocs(q);
    const summaries: BriefSummary[] = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const sessionData = data.sessionData as Record<string, unknown> | undefined;
      return {
        id: String(data.projectId || docSnap.id),
        projectTitle: String(data.projectName || 'Untitled Project'),
        version: typeof data.version === 'number' ? data.version : 1,
        clientName: String(data.clientName || ''),
        clientWhatsapp: typeof sessionData?.clientWhatsapp === 'string' ? sessionData.clientWhatsapp : '',
        clientEmail: String(data.clientEmail || ''),
        readinessScore: typeof data.readinessScore === 'number' ? data.readinessScore : 0,
        ambiguityScore: typeof data.ambiguityScore === 'number' ? data.ambiguityScore : 0,
        status:
          data.status === 'ready' || data.status === 'partial' || data.status === 'high_risk'
            ? data.status
            : 'high_risk',
        confirmedCount: typeof data.confirmedCount === 'number' ? data.confirmedCount : 0,
        unclearCount: typeof data.unclearCount === 'number' ? data.unclearCount : 0,
        missingCount: typeof data.missingCount === 'number' ? data.missingCount : 0,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      };
    });
    return summaries.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getFirestoreProjectById(
  projectId: string
): Promise<BriefSessionState | null> {
  const safeId = toSafeProjectId(projectId);
  const path = `projects/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'projects', safeId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const rawSession = data.sessionData as BriefSessionState | undefined;
    if (!rawSession) return null;
    const sanitized = sanitizeSessionFromStorage(rawSession);
    if (!sanitized) return null;
    return {
      ...sanitized,
      id: safeId,
      projectTitle: String(data.projectName || sanitized.projectTitle),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveFirestoreProject(
  userId: string,
  session: BriefSessionState
): Promise<string> {
  const projectId = toSafeProjectId(session.id || crypto.randomUUID());
  const projectRef = doc(db, 'projects', projectId);
  const path = `projects/${projectId}`;

  const readiness = computeReadinessScore(session.auditItems);
  const ml =
    session.mlAnalysis ??
    computeMlIntelligenceReport({
      auditItems: session.auditItems,
      questions: session.questions,
      guardrails: session.guardrails,
    });
  const status: 'high_risk' | 'partial' | 'ready' =
    readiness.riskTier === 'high'
      ? 'high_risk'
      : readiness.riskTier === 'partial'
      ? 'partial'
      : 'ready';

  const cleanSession = stripUndefinedDeep({
    ...session,
    id: projectId,
    hasUnsavedEdits: false,
    mlAnalysis: ml,
  });

  const projectName = (session.projectTitle?.trim() || 'Untitled Project').slice(0, 200);
  const originalClientRequest = (
    (session.cleanedOriginalText || session.rawOriginalText || '').trim() || projectName
  ).slice(0, 20000);
  const clientName = (session.clientName || '').trim().slice(0, 120);
  const clientEmail = (session.clientEmail || '').trim().slice(0, 254);

  try {
    const existingSnap = await getDoc(projectRef);
    if (!existingSnap.exists()) {
      await setDoc(projectRef, {
        projectId,
        userId,
        projectName,
        originalClientRequest: originalClientRequest || projectName,
        clientName,
        clientEmail,
        version: Math.max(1, Math.min(1000, Math.round(session.version || 1))),
        readinessScore: readiness.score,
        ambiguityScore: ml.ambiguityScore,
        confirmedCount: readiness.confirmedCount,
        unclearCount: readiness.unclearCount,
        missingCount: readiness.missingCount,
        status,
        sessionData: cleanSession,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(projectRef, {
        projectName,
        clientName,
        clientEmail,
        version: Math.max(1, Math.min(1000, Math.round(session.version || 1))),
        readinessScore: readiness.score,
        ambiguityScore: ml.ambiguityScore,
        confirmedCount: readiness.confirmedCount,
        unclearCount: readiness.unclearCount,
        missingCount: readiness.missingCount,
        status,
        sessionData: cleanSession,
        updatedAt: serverTimestamp(),
      });
    }
    return projectId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function renameFirestoreProject(
  projectId: string,
  nextTitle: string
): Promise<void> {
  const safeId = toSafeProjectId(projectId);
  const path = `projects/${safeId}`;
  const cleanTitle = nextTitle.trim().slice(0, 200);
  if (!cleanTitle) return;
  try {
    await updateDoc(doc(db, 'projects', safeId), {
      projectName: cleanTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFirestoreProject(projectId: string): Promise<void> {
  const safeId = toSafeProjectId(projectId);
  const path = `projects/${safeId}`;
  try {
    await deleteDoc(doc(db, 'projects', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function recordFirestoreProjectVersion(
  userId: string,
  projectId: string,
  session: BriefSessionState,
  replyText = ''
): Promise<void> {
  const safeProjectId = toSafeProjectId(projectId);
  const versionNum = Math.max(1, Math.min(1000, Math.round(session.version || 1)));
  const versionId = `v${versionNum}`;
  const path = `projects/${safeProjectId}/versions/${versionId}`;
  const versionRef = doc(db, 'projects', safeProjectId, 'versions', versionId);

  const readiness = computeReadinessScore(session.auditItems);
  const ml =
    session.mlAnalysis ??
    computeMlIntelligenceReport({
      auditItems: session.auditItems,
      questions: session.questions,
      guardrails: session.guardrails,
    });

  try {
    const snap = await getDoc(versionRef);
    if (snap.exists()) return; // Versions are immutable in firestore.rules
    await setDoc(versionRef, {
      versionId,
      projectId: safeProjectId,
      userId,
      version: versionNum,
      replyText: replyText.slice(0, 20000),
      readinessScore: readiness.score,
      ambiguityScore: ml.ambiguityScore,
      snapshot: stripUndefinedDeep(session),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
