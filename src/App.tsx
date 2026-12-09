import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { Check, ClipboardList, Layers, Loader2, Menu, Moon, ShieldCheck, Sun } from 'lucide-react';
import { AccountSettingsView } from './components/AccountSettingsView';
import { AiAnalysisSummaryPanel } from './components/AiAnalysisSummaryPanel';
import { AnalysisHistoryView } from './components/AnalysisHistoryView';
import { AuthPage } from './components/AuthPage';
import { ClientContactBar } from './components/ClientContactBar';
import { ClientQuestionsTab } from './components/ClientQuestionsTab';
import { DashboardView } from './components/DashboardView';
import { EditableBriefTab } from './components/EditableBriefTab';
import { HeaderBar } from './components/HeaderBar';
import { InputStage } from './components/InputStage';
import {
  ArchitectureGuardrailsModal,
  ClearSessionModal,
  ClientReplyModal,
  ResponsibleAiModal,
} from './components/Modals';
import { PrintBriefDocument } from './components/PrintBriefDocument';
import { ProjectsView } from './components/ProjectsView';
import { ReadinessBanner } from './components/ReadinessBanner';
import { RequirementAuditTab } from './components/RequirementAuditTab';
import { SavedBriefsDrawer } from './components/SavedBriefsDrawer';
import { SidebarNav, type SaasViewKey } from './components/SidebarNav';
import { SourceEvidencePane, type ActiveHighlight } from './components/SourceEvidencePane';
import { VersionDiffTab } from './components/VersionDiffTab';
import { WhatsAppTrackerPanel } from './components/WhatsAppTrackerPanel';
import { auth, testFirestoreConnection } from './firebase';
import { analyzeClientRequest, reanalyzeWithClientReply } from './services/briefEngine';
import {
  deleteFirestoreProject,
  ensureFirestoreUserProfile,
  getFirestoreProjectById,
  listFirestoreProjects,
  recordFirestoreProjectVersion,
  renameFirestoreProject,
  saveFirestoreProject,
} from './services/firestoreProjects';
import type {
  AuditCategory,
  AuditItem,
  BriefSectionKey,
  BriefSessionState,
  BriefSummary,
  QuestionPriority,
  RequirementStatus,
  SystemConfigStatus,
  UserProfile,
} from './types/brief';
import {
  buildInitialSession,
  composeClientMessage,
  computeMlIntelligenceReport,
  computeReadinessScore,
  generateBriefMarkdown,
  mergeReanalysisResult,
  preprocessClientText,
  sanitizeSessionFromStorage,
  validateClientInput,
} from './utils/briefLogic';

type RightPaneTabKey = 'brief' | 'questions' | 'diff';
type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'briefready_theme';

const RIGHT_TAB_CONFIG: Array<{ key: RightPaneTabKey; label: string; shortLabel: string }> = [
  {
    key: 'brief',
    label: 'Editable Draft Brief & Deliverables Checklist',
    shortLabel: 'Draft Brief & Checklist',
  },
  {
    key: 'questions',
    label: 'Prioritized Client Questions & Message Composer',
    shortLabel: 'Client Questions',
  },
  {
    key: 'diff',
    label: 'Client Reply & v2 Diff',
    shortLabel: 'Client Reply & v2 Diff',
  },
];

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage restriction
  }
  return 'light';
}

function mergeBriefSummaries(serverList: BriefSummary[], cloudList: BriefSummary[]): BriefSummary[] {
  const map = new Map<string, BriefSummary>();
  for (const item of [...cloudList, ...serverList]) {
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      continue;
    }
    const existingTime = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
    const itemTime = Date.parse(item.updatedAt || item.createdAt || '') || 0;
    if (itemTime >= existingTime) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const tA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
    const tB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
    return tB - tA;
  });
}

function toSummaryFromSession(session: BriefSessionState): BriefSummary | null {
  if (!session.id) return null;
  const readiness = computeReadinessScore(session.auditItems);
  const ml =
    session.mlAnalysis ??
    computeMlIntelligenceReport({
      auditItems: session.auditItems,
      questions: session.questions,
      guardrails: session.guardrails,
    });
  return {
    id: session.id,
    projectTitle: session.projectTitle,
    version: session.version,
    clientName: session.clientName ?? '',
    clientWhatsapp: session.clientWhatsapp ?? '',
    clientEmail: session.clientEmail ?? '',
    readinessScore: readiness.score,
    ambiguityScore: ml.ambiguityScore,
    status:
      readiness.riskTier === 'high'
        ? 'high_risk'
        : readiness.riskTier === 'partial'
        ? 'partial'
        : 'ready',
    confirmedCount: readiness.confirmedCount,
    unclearCount: readiness.unclearCount,
    missingCount: readiness.missingCount,
    createdAt: session.analyzedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export default function App() {
  // Appearance Theme (Light / Dark)
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  // Auth & System Configuration Bootstrap
  const [authChecking, setAuthChecking] = useState(true);
  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [configStatus, setConfigStatus] = useState<SystemConfigStatus | null>(null);

  // SaaS Shell & Projects Library
  const [activeView, setActiveView] = useState<SaasViewKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isSavedDrawerOpen, setIsSavedDrawerOpen] = useState(false);
  const [isWhatsAppDrawerOpen, setIsWhatsAppDrawerOpen] = useState(false);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [briefSummaries, setBriefSummaries] = useState<BriefSummary[]>([]);

  // Active Brief Workspace State (starts completely empty — zero demo data)
  const [inputText, setInputText] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [session, setSession] = useState<BriefSessionState | null>(null);

  // Right pane tab & interactive source highlighting
  const [rightTab, setRightTab] = useState<RightPaneTabKey>('brief');
  const [hoveredHighlight, setHoveredHighlight] = useState<ActiveHighlight | null>(null);
  const [lockedHighlight, setLockedHighlight] = useState<ActiveHighlight | null>(null);
  const scrollCounterRef = useRef(0);

  // Client contact save state
  const [isSavingContact, setIsSavingContact] = useState(false);

  // Modals & reply flow
  const [isReplyModalOpen, setIsReplyModalOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyError, setReplyError] = useState<string | null>(null);
  const [isReanalyzing, setIsReanalyzing] = useState(false);
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [isArchitectureOpen, setIsArchitectureOpen] = useState(false);
  const [isResponsibleAiOpen, setIsResponsibleAiOpen] = useState(false);

  // Subtle toast notifications
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Debounced server + Firestore persistence timer
  const syncTimerRef = useRef<number | null>(null);

  // Accessible tab refs for keyboard navigation
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3400);
  }, []);

  // Apply Tailwind dark class cleanly on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  // Warn before accidental tab close when active unsaved edits exist
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (session?.hasUnsavedEdits) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [session?.hasUnsavedEdits]);

  const isGoogleCloudEligible = useCallback((user: UserProfile | null) => {
    return Boolean(
      user?.authProvider === 'google' && auth.currentUser && auth.currentUser.emailVerified
    );
  }, []);

  const syncProjectToFirestoreIfEligible = useCallback(
    async (user: UserProfile | null, targetSession: BriefSessionState, replyForVersion?: string) => {
      if (!isGoogleCloudEligible(user) || !auth.currentUser) return;
      try {
        const savedId = await saveFirestoreProject(auth.currentUser.uid, targetSession);
        if (replyForVersion !== undefined) {
          await recordFirestoreProjectVersion(
            auth.currentUser.uid,
            savedId,
            targetSession,
            replyForVersion
          );
        }
      } catch (err) {
        console.warn('[BriefReady Firestore Sync] Non-blocking sync warning:', err);
      }
    },
    [isGoogleCloudEligible]
  );

  const loadProjects = useCallback(
    async (user: UserProfile | null) => {
      if (!user) {
        setBriefSummaries([]);
        return;
      }
      setIsLoadingProjects(true);
      try {
        let serverSummaries: BriefSummary[] = [];
        try {
          const resp = await fetch('/api/briefs', { credentials: 'include' });
          if (resp.ok) {
            const payload = (await resp.json()) as { briefs?: BriefSummary[] };
            if (Array.isArray(payload.briefs)) {
              serverSummaries = payload.briefs;
            }
          }
        } catch {
          // ignore server fetch errors
        }

        let cloudSummaries: BriefSummary[] = [];
        if (isGoogleCloudEligible(user) && auth.currentUser) {
          try {
            cloudSummaries = await listFirestoreProjects(auth.currentUser.uid);
          } catch (err) {
            console.warn('[BriefReady Firestore List]', err);
          }
        }

        setBriefSummaries(mergeBriefSummaries(serverSummaries, cloudSummaries));
      } finally {
        setIsLoadingProjects(false);
      }
    },
    [isGoogleCloudEligible]
  );

  // Bootstrap config status and authenticated session on initial mount
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const [cfgRes, sessionRes] = await Promise.all([
          fetch('/api/system/config-status').catch(() => null),
          fetch('/api/auth/session', { credentials: 'include' }).catch(() => null),
        ]);

        if (!active) return;

        if (cfgRes && cfgRes.ok) {
          const cfg = (await cfgRes.json()) as SystemConfigStatus;
          setConfigStatus(cfg);
        }

        if (sessionRes && sessionRes.ok) {
          const data = (await sessionRes.json()) as {
            authenticated?: boolean;
            user?: UserProfile | null;
          };
          if (data.authenticated && data.user) {
            setAuthUser(data.user);
            if (data.user.themePreference === 'dark' || data.user.themePreference === 'light') {
              setTheme(data.user.themePreference);
            }
          }
        }
      } finally {
        if (active) setAuthChecking(false);
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // Load user's saved briefs and verify Firestore connection after auth state settles
  useEffect(() => {
    if (!authUser) {
      setBriefSummaries([]);
      return;
    }

    const initPostAuth = async () => {
      if (isGoogleCloudEligible(authUser) && auth.currentUser) {
        void testFirestoreConnection();
        try {
          await ensureFirestoreUserProfile(auth.currentUser, authUser);
        } catch (err) {
          console.warn('[BriefReady Firestore Profile]', err);
        }
      }
      await loadProjects(authUser);
    };

    void initPostAuth();
  }, [authUser, isGoogleCloudEligible, loadProjects]);

  // Real-time SSE updates when authenticated
  useEffect(() => {
    if (!authUser) return;
    const eventSource = new EventSource('/api/events/stream', { withCredentials: true });
    eventSource.addEventListener('brief:updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          briefId?: string;
          session?: BriefSessionState;
        };
        if (parsed.session) {
          const sanitized = sanitizeSessionFromStorage(parsed.session);
          if (sanitized) {
            setSession((prev) => (prev?.id === sanitized.id ? sanitized : prev));
            void loadProjects(authUser);
          }
        }
      } catch {
        // ignore malformed SSE event
      }
    });
    return () => {
      eventSource.close();
    };
  }, [authUser, loadProjects]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      if (authUser) {
        void fetch('/api/auth/profile', {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ themePreference: next }),
        }).catch(() => {});
        if (isGoogleCloudEligible(authUser) && auth.currentUser) {
          void ensureFirestoreUserProfile(auth.currentUser, {
            ...authUser,
            themePreference: next,
          }).catch(() => {});
        }
      }
      return next;
    });
  }, [authUser, isGoogleCloudEligible]);

  const handleAuthenticated = useCallback(
    (user: UserProfile, meta?: { recoveredMessage?: string }) => {
      setAuthUser(user);
      if (user.themePreference === 'dark' || user.themePreference === 'light') {
        setTheme(user.themePreference);
      }
      setActiveView('dashboard');
      if (meta?.recoveredMessage) {
        showToast(meta.recoveredMessage);
      } else {
        showToast(`Welcome back, ${user.fullName.split(' ')[0]}`);
      }
    },
    [showToast]
  );

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
    } catch {
      // continue cleanup
    }
    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch {
      // ignore firebase signOut error
    }
    setAuthUser(null);
    setSession(null);
    setBriefSummaries([]);
    setInputText('');
    setValidationError(null);
    setNetworkError(null);
    setActiveView('dashboard');
    showToast('Signed out securely');
  }, [showToast]);

  const persistSessionToBackend = useCallback(
    async (targetSession: BriefSessionState) => {
      if (!authUser || !targetSession.id) return;
      try {
        const res = await fetch(`/api/briefs/${encodeURIComponent(targetSession.id)}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ session: { ...targetSession, hasUnsavedEdits: false } }),
        });
        if (res.ok) {
          setSession((curr) =>
            curr && curr.id === targetSession.id ? { ...curr, hasUnsavedEdits: false } : curr
          );
        }
      } catch (err) {
        console.warn('[BriefReady Sync] Server patch failed:', err);
      }
      await syncProjectToFirestoreIfEligible(authUser, targetSession);
    },
    [authUser, syncProjectToFirestoreIfEligible]
  );

  // Update active brief state + recalculate ML summary + debounce persistence to Express & Firestore
  const updateActiveSession = useCallback(
    (updater: (prev: BriefSessionState) => BriefSessionState) => {
      setSession((prev) => {
        if (!prev) return prev;
        const updated = updater(prev);
        const mlAnalysis = computeMlIntelligenceReport({
          auditItems: updated.auditItems,
          questions: updated.questions,
          guardrails: updated.guardrails,
        });
        const next: BriefSessionState = {
          ...updated,
          mlAnalysis,
        };

        const summary = toSummaryFromSession(next);
        if (summary) {
          setBriefSummaries((prevList) => mergeBriefSummaries([summary], prevList));
        }

        if (syncTimerRef.current) {
          window.clearTimeout(syncTimerRef.current);
        }
        syncTimerRef.current = window.setTimeout(() => {
          void persistSessionToBackend(next);
        }, 600);

        return next;
      });
    },
    [persistSessionToBackend]
  );

  const readiness = useMemo(() => {
    if (!session) return null;
    return computeReadinessScore(session.auditItems);
  }, [session]);

  const activeHighlight = hoveredHighlight ?? lockedHighlight;

  // Open an existing saved brief from Express or Cloud Firestore
  const handleOpenProject = useCallback(
    async (briefId: string) => {
      let loaded: BriefSessionState | null = null;
      try {
        const resp = await fetch(`/api/briefs/${encodeURIComponent(briefId)}`, {
          credentials: 'include',
        });
        if (resp.ok) {
          const payload = (await resp.json()) as { brief?: BriefSessionState };
          if (payload.brief) {
            loaded = sanitizeSessionFromStorage(payload.brief);
          }
        }
      } catch {
        // fallback to Firestore below
      }

      if (!loaded && isGoogleCloudEligible(authUser)) {
        try {
          loaded = await getFirestoreProjectById(briefId);
        } catch (err) {
          console.warn('[BriefReady Open Firestore]', err);
        }
      }

      if (!loaded) {
        showToast('Saved brief could not be loaded');
        void loadProjects(authUser);
        return;
      }

      if (!loaded.mlAnalysis) {
        loaded.mlAnalysis = computeMlIntelligenceReport({
          auditItems: loaded.auditItems,
          questions: loaded.questions,
          guardrails: loaded.guardrails,
        });
      }

      setSession(loaded);
      setActiveView('workspace');
      setIsSavedDrawerOpen(false);
      setRightTab('brief');
      setLockedHighlight(null);
      setHoveredHighlight(null);
    },
    [authUser, isGoogleCloudEligible, loadProjects, showToast]
  );

  const handleRenameProject = useCallback(
    async (briefId: string, nextTitle: string) => {
      const cleanTitle = nextTitle.trim();
      if (!cleanTitle) return;

      setBriefSummaries((prev) =>
        prev.map((p) => (p.id === briefId ? { ...p, projectTitle: cleanTitle } : p))
      );
      setSession((prev) =>
        prev && prev.id === briefId ? { ...prev, projectTitle: cleanTitle } : prev
      );

      try {
        await fetch(`/api/briefs/${encodeURIComponent(briefId)}/rename`, {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ projectTitle: cleanTitle }),
        });
      } catch {
        // ignore network error; Firestore may still succeed
      }

      if (isGoogleCloudEligible(authUser)) {
        try {
          await renameFirestoreProject(briefId, cleanTitle);
        } catch (err) {
          console.warn('[BriefReady Firestore Rename]', err);
        }
      }

      showToast('Project title updated');
    },
    [authUser, isGoogleCloudEligible, showToast]
  );

  const triggerMarkdownDownload = useCallback(
    (target: BriefSessionState) => {
      const md = generateBriefMarkdown(target);
      const slug = target.projectTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const filename = `${slug || 'project-brief'}-v${target.version}.md`;
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(`Downloaded ${filename}`);
    },
    [showToast]
  );

  const handleDownloadProjectById = useCallback(
    async (briefId: string) => {
      if (session?.id === briefId) {
        triggerMarkdownDownload(session);
        return;
      }
      let target: BriefSessionState | null = null;
      try {
        const resp = await fetch(`/api/briefs/${encodeURIComponent(briefId)}`, {
          credentials: 'include',
        });
        if (resp.ok) {
          const payload = (await resp.json()) as { brief?: BriefSessionState };
          if (payload.brief) target = sanitizeSessionFromStorage(payload.brief);
        }
      } catch {
        // fallback
      }
      if (!target && isGoogleCloudEligible(authUser)) {
        target = await getFirestoreProjectById(briefId).catch(() => null);
      }
      if (!target) {
        showToast('Unable to export brief');
        return;
      }
      triggerMarkdownDownload(target);
    },
    [authUser, isGoogleCloudEligible, session, showToast, triggerMarkdownDownload]
  );

  const handleDeleteProject = useCallback(
    async (briefId: string) => {
      try {
        await fetch(`/api/briefs/${encodeURIComponent(briefId)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
      } catch {
        // ignore server delete error
      }
      if (isGoogleCloudEligible(authUser)) {
        try {
          await deleteFirestoreProject(briefId);
        } catch (err) {
          console.warn('[BriefReady Firestore Delete]', err);
        }
      }
      if (session?.id === briefId) {
        setSession(null);
      }
      setBriefSummaries((prev) => prev.filter((p) => p.id !== briefId));
      showToast('Project brief deleted');
    },
    [authUser, isGoogleCloudEligible, session?.id, showToast]
  );

  // Run initial v1 extraction via protected server `/api/analyze` (@google/genai)
  const handleAnalyze = useCallback(async () => {
    setValidationError(null);
    setNetworkError(null);

    const preprocessed = preprocessClientText(inputText);
    const validation = validateClientInput(preprocessed.cleanedText);
    if (!validation.valid) {
      setValidationError(validation.error ?? 'Please paste a valid client project request.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const data = await analyzeClientRequest(preprocessed.cleanedText);

      if (data.isValidProjectRequest === false) {
        setValidationError(
          data.validationMessage ||
            'This text does not appear to be a client project request. Please paste an actual project email or chat message.'
        );
        return;
      }

      const nextSession =
        data.session ??
        buildInitialSession(
          inputText,
          preprocessed.cleanedText,
          preprocessed.strippedFooter,
          data
        );
      if (data.briefId && !nextSession.id) {
        nextSession.id = data.briefId;
      }
      if (!nextSession.mlAnalysis) {
        nextSession.mlAnalysis = computeMlIntelligenceReport({
          auditItems: nextSession.auditItems,
          questions: nextSession.questions,
          guardrails: nextSession.guardrails,
        });
      }

      setSession(nextSession);
      setActiveView('workspace');
      setRightTab('brief');
      setLockedHighlight(null);
      setHoveredHighlight(null);

      await syncProjectToFirestoreIfEligible(authUser, nextSession, '');
      await loadProjects(authUser);
    } catch (err: unknown) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const message =
        err instanceof Error
          ? err.message
          : 'Error while running brief extraction. Verify GEMINI_API_KEY in Settings > Secrets and retry.';
      if (status === 401) {
        setAuthUser(null);
        showToast('Your session expired. Please sign in again.');
      } else if (status === 422) {
        setValidationError(message);
      } else {
        setNetworkError(message);
      }
    } finally {
      setIsAnalyzing(false);
    }
  }, [authUser, inputText, loadProjects, showToast, syncProjectToFirestoreIfEligible]);

  // Run incremental v1 -> v2 reply diffing via protected server `/api/reanalyze`
  const handleReanalyze = useCallback(async () => {
    if (!session) return;
    setReplyError(null);

    if (!replyText.trim()) {
      setReplyError('Please paste the client’s real reply before generating the updated brief.');
      return;
    }

    const preprocessed = preprocessClientText(replyText);
    const cleanedReply = preprocessed.cleanedText.trim();
    if (cleanedReply.length < 3) {
      setReplyError('The pasted reply is too short to extract project updates.');
      return;
    }

    setIsReanalyzing(true);
    try {
      const data = await reanalyzeWithClientReply({
        briefId: session.id,
        cleanedOriginalText: session.cleanedOriginalText,
        previousReplies: session.clientReplies.map((r) => r.cleanedText),
        newReplyText: cleanedReply,
        currentAuditItems: session.auditItems,
        currentBriefSections: session.briefSections,
        prevSession: session,
      });

      if (data.isValidReply === false) {
        setReplyError(
          data.validationMessage ||
            'Could not extract project updates from that message. Paste the client’s actual reply.'
        );
        return;
      }

      const merged =
        data.session ??
        mergeReanalysisResult(
          session,
          replyText,
          cleanedReply,
          preprocessed.strippedFooter,
          data
        );
      if (!merged.mlAnalysis) {
        merged.mlAnalysis = computeMlIntelligenceReport({
          auditItems: merged.auditItems,
          questions: merged.questions,
          guardrails: merged.guardrails,
        });
      }

      setSession(merged);
      setIsReplyModalOpen(false);
      setReplyText('');
      setRightTab('diff');
      setLockedHighlight(null);
      setHoveredHighlight(null);

      await syncProjectToFirestoreIfEligible(authUser, merged, cleanedReply);
      await loadProjects(authUser);
      showToast(`Brief updated to v${merged.version} — diff view ready`);
    } catch (err: unknown) {
      setReplyError(
        err instanceof Error ? err.message : 'Error while updating the brief. Please retry.'
      );
    } finally {
      setIsReanalyzing(false);
    }
  }, [authUser, loadProjects, replyText, session, showToast, syncProjectToFirestoreIfEligible]);

  // Direct import from WhatsApp Client Sync: Analyze an inbound client message as a new v1 Brief
  const handleAnalyzeWhatsAppInbound = useCallback(
    async (rawMessage: string, contactName?: string, phoneE164?: string) => {
      setIsWhatsAppDrawerOpen(false);
      setActiveView('workspace');
      setSession(null);
      setInputText(rawMessage);
      setValidationError(null);
      setNetworkError(null);

      const preprocessed = preprocessClientText(rawMessage);
      const validation = validateClientInput(preprocessed.cleanedText);
      if (!validation.valid) {
        setValidationError(validation.error ?? 'Please review the imported WhatsApp message.');
        return;
      }

      setIsAnalyzing(true);
      try {
        const data = await analyzeClientRequest(preprocessed.cleanedText);
        if (data.isValidProjectRequest === false) {
          setValidationError(
            data.validationMessage ||
              'This WhatsApp message did not contain enough project scope details to build a brief.'
          );
          return;
        }

        const nextSession =
          data.session ??
          buildInitialSession(
            rawMessage,
            preprocessed.cleanedText,
            preprocessed.strippedFooter,
            data
          );
        if (data.briefId && !nextSession.id) {
          nextSession.id = data.briefId;
        }
        if (contactName && !nextSession.clientName) {
          nextSession.clientName = contactName;
        }
        if (phoneE164) {
          nextSession.clientWhatsapp = phoneE164;
        }
        if (!nextSession.mlAnalysis) {
          nextSession.mlAnalysis = computeMlIntelligenceReport({
            auditItems: nextSession.auditItems,
            questions: nextSession.questions,
            guardrails: nextSession.guardrails,
          });
        }

        setSession(nextSession);
        setRightTab('brief');
        setLockedHighlight(null);
        setHoveredHighlight(null);
        if (nextSession.id && (contactName || phoneE164)) {
          await persistSessionToBackend(nextSession);
        }
        await syncProjectToFirestoreIfEligible(authUser, nextSession, '');
        await loadProjects(authUser);
        showToast('Imported WhatsApp client message into v1 Brief');
      } catch (err: unknown) {
        setNetworkError(
          err instanceof Error ? err.message : 'Unable to analyze imported WhatsApp message.'
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [authUser, loadProjects, persistSessionToBackend, showToast, syncProjectToFirestoreIfEligible]
  );

  // Direct import from WhatsApp Client Sync: Merge an inbound WhatsApp message as a Client Reply (v1 -> v2)
  const handleMergeWhatsAppInboundReply = useCallback(
    async (rawMessage: string, targetBriefId?: string) => {
      let targetSession = session;
      if (targetBriefId && (!targetSession || targetSession.id !== targetBriefId)) {
        try {
          const resp = await fetch(`/api/briefs/${encodeURIComponent(targetBriefId)}`, {
            credentials: 'include',
          });
          if (resp.ok) {
            const payload = (await resp.json()) as { brief?: BriefSessionState };
            if (payload.brief) {
              targetSession = sanitizeSessionFromStorage(payload.brief);
            }
          }
        } catch {
          // ignore
        }
      }

      if (!targetSession) {
        showToast('Open or analyze a brief first to merge a WhatsApp client reply.');
        return;
      }

      setIsWhatsAppDrawerOpen(false);
      setActiveView('workspace');
      setSession(targetSession);
      setRightTab('diff');
      setReplyText(rawMessage);
      setReplyError(null);

      const preprocessed = preprocessClientText(rawMessage);
      const cleanedReply = preprocessed.cleanedText.trim();
      if (cleanedReply.length < 3) {
        setReplyError('The WhatsApp reply is too short to extract updates.');
        return;
      }

      setIsReanalyzing(true);
      try {
        const data = await reanalyzeWithClientReply({
          briefId: targetSession.id,
          cleanedOriginalText: targetSession.cleanedOriginalText,
          previousReplies: targetSession.clientReplies.map((r) => r.cleanedText),
          newReplyText: cleanedReply,
          currentAuditItems: targetSession.auditItems,
          currentBriefSections: targetSession.briefSections,
          prevSession: targetSession,
        });

        if (data.isValidReply === false) {
          setReplyError(
            data.validationMessage ||
              'Could not extract project updates from that WhatsApp message.'
          );
          return;
        }

        const merged =
          data.session ??
          mergeReanalysisResult(
            targetSession,
            rawMessage,
            cleanedReply,
            preprocessed.strippedFooter,
            data
          );
        if (!merged.mlAnalysis) {
          merged.mlAnalysis = computeMlIntelligenceReport({
            auditItems: merged.auditItems,
            questions: merged.questions,
            guardrails: merged.guardrails,
          });
        }

        setSession(merged);
        setReplyText('');
        setRightTab('diff');
        setLockedHighlight(null);
        setHoveredHighlight(null);

        await syncProjectToFirestoreIfEligible(authUser, merged, cleanedReply);
        await loadProjects(authUser);
        showToast(`Merged WhatsApp reply — Brief upgraded to v${merged.version}`);
      } catch (err: unknown) {
        setReplyError(
          err instanceof Error ? err.message : 'Unable to merge WhatsApp reply right now.'
        );
      } finally {
        setIsReanalyzing(false);
      }
    },
    [authUser, loadProjects, session, showToast, syncProjectToFirestoreIfEligible]
  );

  // Save Client Name & Email directly to server + Firestore
  const handleSaveClientContact = useCallback(
    async (contact: { clientName: string; clientEmail: string }) => {
      if (!session) return;
      setIsSavingContact(true);
      try {
        const nextSession: BriefSessionState = {
          ...session,
          clientName: contact.clientName,
          clientEmail: contact.clientEmail,
          hasUnsavedEdits: false,
        };
        setSession(nextSession);
        await persistSessionToBackend(nextSession);
        await loadProjects(authUser);
        showToast('Client contact saved');
      } finally {
        setIsSavingContact(false);
      }
    },
    [authUser, loadProjects, persistSessionToBackend, session, showToast]
  );

  // Quote hover & click handlers
  const handleHoverAuditItem = useCallback((item: AuditItem | null) => {
    if (!item || !item.verbatimQuote || item.status === 'MISSING') {
      setHoveredHighlight(null);
      return;
    }
    scrollCounterRef.current += 1;
    setHoveredHighlight({
      itemId: item.id,
      quote: item.verbatimQuote,
      status: item.status,
      source: item.quoteSource ?? 'original',
      scrollTrigger: scrollCounterRef.current,
    });
  }, []);

  const handleSelectAuditItem = useCallback((item: AuditItem) => {
    if (!item.verbatimQuote || item.status === 'MISSING') return;
    scrollCounterRef.current += 1;
    setLockedHighlight((prev) =>
      prev?.itemId === item.id
        ? null
        : {
            itemId: item.id,
            quote: item.verbatimQuote!,
            status: item.status,
            source: item.quoteSource ?? 'original',
            scrollTrigger: scrollCounterRef.current,
          }
    );
  }, []);

  const handleHighlightTermFromMl = useCallback(
    (phraseOrQuote: string) => {
      if (!session) return;
      const lower = phraseOrQuote.toLowerCase();
      const match = session.auditItems.find(
        (item) =>
          item.verbatimQuote?.toLowerCase().includes(lower) ||
          item.flaggedPhrase?.toLowerCase() === lower
      );
      if (match && match.verbatimQuote) {
        handleSelectAuditItem(match);
      }
    },
    [handleSelectAuditItem, session]
  );

  // Editable brief & checklist handlers
  const handleUpdateBriefSection = useCallback(
    (key: BriefSectionKey, content: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        briefSections: {
          ...prev.briefSections,
          [key]: {
            ...prev.briefSections[key],
            content,
            editedByUser: true,
          },
        },
      }));
    },
    [updateActiveSession]
  );

  const handleToggleChecklist = useCallback(
    (id: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        checklist: prev.checklist.map((item) =>
          item.id === id ? { ...item, completed: !item.completed } : item
        ),
      }));
    },
    [updateActiveSession]
  );

  const handleUpdateChecklistLabel = useCallback(
    (id: string, label: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        checklist: prev.checklist.map((item) =>
          item.id === id
            ? {
                ...item,
                label,
                editedByUser: true,
                isToBeConfirmed: label.includes('[To be confirmed]'),
              }
            : item
        ),
      }));
    },
    [updateActiveSession]
  );

  const handleAddChecklistItem = useCallback(
    (label: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        checklist: [
          ...prev.checklist,
          {
            id: `chk-manual-${Date.now()}`,
            label,
            completed: false,
            isToBeConfirmed: label.includes('[To be confirmed]'),
            editedByUser: true,
          },
        ],
      }));
    },
    [updateActiveSession]
  );

  const handleDeleteChecklistItem = useCallback(
    (id: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        checklist: prev.checklist.filter((item) => item.id !== id),
      }));
    },
    [updateActiveSession]
  );

  // Client Questions & Message Composer handlers
  const handleToggleQuestion = useCallback(
    (id: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        questions: prev.questions.map((q) =>
          q.id === id ? { ...q, selected: !q.selected } : q
        ),
      }));
    },
    [updateActiveSession]
  );

  const handleUpdateQuestionText = useCallback(
    (id: string, text: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        questions: prev.questions.map((q) => (q.id === id ? { ...q, question: text } : q)),
      }));
    },
    [updateActiveSession]
  );

  const handleChangeAuditItemStatus = useCallback(
    (id: string, nextStatus: RequirementStatus) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        auditItems: prev.auditItems.map((item) =>
          item.id === id
            ? {
                ...item,
                status: nextStatus,
                manuallyAdjusted: true,
                demotedUnverified: nextStatus === 'MISSING' ? item.demotedUnverified : false,
              }
            : item
        ),
      }));
    },
    [updateActiveSession]
  );

  const handleUpdateAuditItemText = useCallback(
    (id: string, nextRequirement: string) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        auditItems: prev.auditItems.map((item) =>
          item.id === id
            ? {
                ...item,
                requirement: nextRequirement,
                manuallyAdjusted: true,
              }
            : item
        ),
      }));
    },
    [updateActiveSession]
  );

  const handleAddManualAuditItem = useCallback(
    (payload: { status: RequirementStatus; category: AuditCategory; requirement: string }) => {
      const nextItem: AuditItem = {
        id: `audit-manual-${Date.now()}`,
        category: payload.category,
        status: payload.status,
        requirement: payload.requirement,
        verbatimQuote: undefined,
        flaggedPhrase: undefined,
        riskNote:
          payload.status === 'MISSING'
            ? 'Manually flagged as missing during human scoping review.'
            : payload.status === 'UNCLEAR'
            ? 'Manually flagged for clarification during human scoping review.'
            : undefined,
        quoteSource: 'original',
        manuallyAdjusted: true,
      };
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        auditItems: [nextItem, ...prev.auditItems],
      }));
      showToast('Requirement added to audit');
    },
    [updateActiveSession, showToast]
  );

  const handleUpdateQuestionPriority = useCallback(
    (id: string, priority: QuestionPriority) => {
      updateActiveSession((prev) => ({
        ...prev,
        hasUnsavedEdits: true,
        questions: prev.questions.map((q) => (q.id === id ? { ...q, priority } : q)),
      }));
    },
    [updateActiveSession]
  );

  const handleMoveQuestion = useCallback(
    (id: string, direction: 'up' | 'down') => {
      updateActiveSession((prev) => {
        const idx = prev.questions.findIndex((q) => q.id === id);
        if (idx === -1) return prev;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= prev.questions.length) return prev;
        const nextQuestions = [...prev.questions];
        const [moved] = nextQuestions.splice(idx, 1);
        nextQuestions.splice(targetIdx, 0, moved);
        return {
          ...prev,
          hasUnsavedEdits: true,
          questions: nextQuestions,
        };
      });
    },
    [updateActiveSession]
  );

  const handleChangeEmailSubject = useCallback(
    (emailSubject: string) => {
      updateActiveSession((prev) => ({ ...prev, emailSubject, hasUnsavedEdits: true }));
    },
    [updateActiveSession]
  );

  // Clipboard & Export actions
  const copyToClipboard = useCallback(
    async (text: string, successLabel: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(successLabel);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(successLabel);
      }
    },
    [showToast]
  );

  const handleCopyBriefMarkdown = useCallback(() => {
    if (!session) return;
    copyToClipboard(generateBriefMarkdown(session), 'Full brief & checklist copied');
  }, [session, copyToClipboard]);

  const handleCopyClientQuestions = useCallback(() => {
    if (!session) return;
    const msg = composeClientMessage(
      session.questions,
      'email',
      session.emailSubject || `Clarifying project details — ${session.projectTitle}`,
      session.projectTitle
    );
    copyToClipboard(msg, 'Client questions message copied to clipboard');
  }, [session, copyToClipboard]);

  const handleDownloadMarkdown = useCallback(() => {
    if (!session) return;
    triggerMarkdownDownload(session);
  }, [session, triggerMarkdownDownload]);

  const handlePrintPdf = useCallback(() => {
    window.print();
  }, []);

  // Reset active editor to blank new brief
  const resetToBlankWorkspace = useCallback(() => {
    setSession(null);
    setInputText('');
    setValidationError(null);
    setNetworkError(null);
    setLockedHighlight(null);
    setHoveredHighlight(null);
    setReplyText('');
    setReplyError(null);
    setIsClearModalOpen(false);
    setIsSavedDrawerOpen(false);
    setActiveView('workspace');
  }, []);

  const handleRequestClear = useCallback(() => {
    if (session) {
      setIsClearModalOpen(true);
    } else {
      setInputText('');
      setValidationError(null);
      setNetworkError(null);
    }
  }, [session]);

  const handleConfirmClear = useCallback(() => {
    resetToBlankWorkspace();
    showToast('Ready for a new client request');
  }, [resetToBlankWorkspace, showToast]);

  const handleStartNewBriefFromSidebar = useCallback(() => {
    resetToBlankWorkspace();
  }, [resetToBlankWorkspace]);

  // Accessible keyboard navigation for right-pane tabs
  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex = currentIndex;
    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % RIGHT_TAB_CONFIG.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + RIGHT_TAB_CONFIG.length) % RIGHT_TAB_CONFIG.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = RIGHT_TAB_CONFIG.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    setRightTab(RIGHT_TAB_CONFIG[nextIndex].key);
    tabRefs.current[nextIndex]?.focus();
  };

  // Loading Splash while checking initial auth cookie
  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-slate-300">
        <Loader2 className="w-7 h-7 animate-spin text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
        <p className="text-xs font-medium">Loading BriefReady workspace...</p>
      </div>
    );
  }

  // Protected Route Gate: Unauthenticated visitors see the SaaS Auth Page
  if (!authUser) {
    return (
      <AuthPage
        configStatus={configStatus}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const activeMlAnalysis =
    session?.mlAnalysis ??
    (session
      ? computeMlIntelligenceReport({
          auditItems: session.auditItems,
          questions: session.questions,
          guardrails: session.guardrails,
        })
      : null);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Persistent SaaS Sidebar Navigation */}
      <SidebarNav
        activeView={activeView}
        onSelectView={setActiveView}
        onStartNewBrief={handleStartNewBriefFromSidebar}
        user={authUser}
        projectCount={briefSummaries.length}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onLogout={() => void handleLogout()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Right Main SaaS Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {activeView === 'workspace' ? (
          <HeaderBar
            briefCount={briefSummaries.length}
            hasActiveSession={Boolean(session)}
            hasAnyInput={inputText.trim().length > 0}
            version={session?.version ?? 1}
            readiness={readiness}
            guardrails={session?.guardrails}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onOpenSavedDrawer={() => setIsSavedDrawerOpen(true)}
            onOpenWhatsAppDrawer={() => setIsWhatsAppDrawerOpen(true)}
            onOpenArchitectureModal={() => setIsArchitectureOpen(true)}
            onOpenReplyModal={() => {
              setReplyError(null);
              setIsReplyModalOpen(true);
            }}
            onRequestClear={handleRequestClear}
          />
        ) : (
          <header className="no-print lg:hidden sticky top-0 z-30 h-14 px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                <Menu className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="font-display text-base font-bold text-slate-900 dark:text-white">
                BriefReady
              </span>
            </div>
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </header>
        )}

        {/* Active View Area */}
        <div className="flex-1 no-print">
          {activeView === 'dashboard' && (
            <DashboardView
              user={authUser}
              projects={briefSummaries}
              isLoading={isLoadingProjects}
              onCreateNewBrief={handleStartNewBriefFromSidebar}
              onOpenProject={(id) => void handleOpenProject(id)}
              onRenameProject={handleRenameProject}
              onDownloadProject={handleDownloadProjectById}
              onDeleteProject={handleDeleteProject}
              onViewAllProjects={() => setActiveView('projects')}
            />
          )}

          {activeView === 'projects' && (
            <ProjectsView
              projects={briefSummaries}
              onCreateNewBrief={handleStartNewBriefFromSidebar}
              onOpenProject={(id) => void handleOpenProject(id)}
              onRenameProject={handleRenameProject}
              onDownloadProject={handleDownloadProjectById}
              onDeleteProject={handleDeleteProject}
            />
          )}

          {activeView === 'history' && (
            <AnalysisHistoryView
              projects={briefSummaries}
              onOpenProject={(id) => void handleOpenProject(id)}
            />
          )}

          {activeView === 'whatsapp' && (
            <WhatsAppTrackerPanel
              activeSession={session}
              briefSummaries={briefSummaries}
              onAnalyzeInboundAsNewBrief={(msg, name, phone) =>
                void handleAnalyzeWhatsAppInbound(msg, name, phone)
              }
              onMergeInboundAsReply={(msg, briefId) =>
                void handleMergeWhatsAppInboundReply(msg, briefId)
              }
              onOpenBriefById={(id) => void handleOpenProject(id)}
              onShowToast={showToast}
            />
          )}

          {activeView === 'settings' && (
            <AccountSettingsView
              user={authUser}
              configStatus={configStatus}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onUserUpdated={(next) => setAuthUser(next)}
              onShowToast={showToast}
            />
          )}

          {activeView === 'workspace' && (!session || !readiness) && (
            <InputStage
              inputText={inputText}
              onInputChange={(val) => {
                setInputText(val);
                if (validationError) setValidationError(null);
                if (networkError) setNetworkError(null);
              }}
              isAnalyzing={isAnalyzing}
              validationError={validationError}
              networkError={networkError}
              onAnalyze={() => void handleAnalyze()}
            />
          )}

          {activeView === 'workspace' && session && readiness && (
            <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
              {/* Readiness Score, Risk Banner, One-Click Copy & Export Toolbar, and v1->v2 Audit Trail */}
              <ReadinessBanner
                projectTitle={session.projectTitle}
                version={session.version}
                readiness={readiness}
                ambiguityScore={activeMlAnalysis?.ambiguityScore}
                versionHistory={session.versionHistory}
                onRenameProject={(nextTitle) => {
                  if (session.id) {
                    void handleRenameProject(session.id, nextTitle);
                  }
                }}
                onCopyClientQuestions={handleCopyClientQuestions}
                onCopyBriefMarkdown={handleCopyBriefMarkdown}
                onDownloadMarkdown={handleDownloadMarkdown}
                onPrintPdf={handlePrintPdf}
              />

              {/* AI & ML Intelligence Summary Panel (Expandable Modules A–E) */}
              {activeMlAnalysis && (
                <AiAnalysisSummaryPanel
                  readiness={readiness}
                  mlAnalysis={activeMlAnalysis}
                  auditItems={session.auditItems}
                  questionsRemaining={session.questions.filter((q) => q.selected).length}
                  onHighlightTerm={handleHighlightTermFromMl}
                />
              )}

              {/* Client Contact Bar (persisted for pre-filled mailto: dispatch) */}
              <ClientContactBar
                briefId={session.id}
                clientName={session.clientName ?? ''}
                clientEmail={session.clientEmail ?? ''}
                isSaving={isSavingContact}
                onSaveContact={(contact) => void handleSaveClientContact(contact)}
              />

              {/* 3-Pane Side-by-Side Editable Review Workspace */}
              <div
                data-testid="three-pane-workspace"
                className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start"
              >
                {/* LEFT PANE (3 cols): Original Request Source with Inline Vague-Term & Quote Highlighting */}
                <div className="xl:col-span-3 xl:sticky xl:top-20">
                  <SourceEvidencePane
                    cleanedOriginalText={session.cleanedOriginalText}
                    strippedOriginalFooter={session.strippedOriginalFooter}
                    clientReplies={session.clientReplies}
                    auditItems={session.auditItems}
                    activeHighlight={activeHighlight}
                    onClearHighlight={() => {
                      setLockedHighlight(null);
                      setHoveredHighlight(null);
                    }}
                  />
                </div>

                {/* CENTER PANE (4 cols): Tri-State Audit & Vague-Term Flags (Inline Edit + Reclassify) */}
                <section
                  aria-label="Tri-State Audit and Vague-Term Flags"
                  className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ClipboardList className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                      <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                        Tri-State Audit &amp; Vague-Term Flags
                      </h2>
                    </div>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {session.auditItems.length} items
                    </span>
                  </div>

                  <div className="p-4">
                    <RequirementAuditTab
                      items={session.auditItems}
                      activeHighlight={activeHighlight}
                      lockedHighlightId={lockedHighlight?.itemId ?? null}
                      onHoverItem={handleHoverAuditItem}
                      onSelectItem={handleSelectAuditItem}
                      onChangeItemStatus={handleChangeAuditItemStatus}
                      onUpdateItemText={handleUpdateAuditItemText}
                      onAddManualItem={handleAddManualAuditItem}
                    />
                  </div>
                </section>

                {/* RIGHT PANE (5 cols): Editable Draft Brief, Checklist, Client Questions & v1->v2 Diff */}
                <section
                  aria-label="Editable Brief, Checklist, Client Questions and Version Diff"
                  className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
                >
                  <div
                    role="tablist"
                    aria-label="Brief output views"
                    className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-800/80 backdrop-blur-sm rounded-t-xl sticky top-16 z-10"
                  >
                    {RIGHT_TAB_CONFIG.map((tab, idx) => {
                      const isSelected = rightTab === tab.key;
                      const badgeCount =
                        tab.key === 'brief'
                          ? session.checklist.length
                          : tab.key === 'questions'
                          ? session.questions.length
                          : session.versionHistory.length;

                      return (
                        <button
                          key={tab.key}
                          ref={(el) => {
                            tabRefs.current[idx] = el;
                          }}
                          id={`tab-${tab.key}`}
                          role="tab"
                          type="button"
                          aria-selected={isSelected}
                          aria-controls={`panel-${tab.key}`}
                          aria-label={tab.label}
                          tabIndex={isSelected ? 0 : -1}
                          onClick={() => setRightTab(tab.key)}
                          onKeyDown={(e) => handleTabKeyDown(e, idx)}
                          className={`px-2.5 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap truncate flex items-center justify-center gap-1.5 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-indigo-600 ${
                            isSelected
                              ? 'border-indigo-600 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300'
                              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <span className="truncate">{tab.shortLabel}</span>
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            ({badgeCount})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Right Pane Tab Panels */}
                  <div
                    id={`panel-${rightTab}`}
                    role="tabpanel"
                    aria-labelledby={`tab-${rightTab}`}
                    className="p-4 sm:p-5"
                  >
                    {rightTab === 'brief' && (
                      <EditableBriefTab
                        briefSections={session.briefSections}
                        checklist={session.checklist}
                        onUpdateSection={handleUpdateBriefSection}
                        onToggleChecklist={handleToggleChecklist}
                        onUpdateChecklistLabel={handleUpdateChecklistLabel}
                        onAddChecklistItem={handleAddChecklistItem}
                        onDeleteChecklistItem={handleDeleteChecklistItem}
                      />
                    )}

                    {rightTab === 'questions' && (
                      <ClientQuestionsTab
                        briefId={session.id}
                        questions={session.questions}
                        emailSubject={session.emailSubject}
                        projectTitle={session.projectTitle}
                        clientEmail={session.clientEmail ?? ''}
                        onToggleQuestion={handleToggleQuestion}
                        onUpdateQuestionText={handleUpdateQuestionText}
                        onUpdateQuestionPriority={handleUpdateQuestionPriority}
                        onMoveQuestion={handleMoveQuestion}
                        onChangeEmailSubject={handleChangeEmailSubject}
                        onCopyMessage={(msg) =>
                          copyToClipboard(msg, 'Client questions message copied to clipboard')
                        }
                        onCopyBriefMarkdown={handleCopyBriefMarkdown}
                        onOpenPasteReplyTab={() => setRightTab('diff')}
                      />
                    )}

                    {rightTab === 'diff' && (
                      <VersionDiffTab
                        version={session.version}
                        readiness={readiness}
                        auditItems={session.auditItems}
                        versionHistory={session.versionHistory}
                        replyText={replyText}
                        onReplyTextChange={(val) => {
                          setReplyText(val);
                          if (replyError) setReplyError(null);
                        }}
                        isReanalyzing={isReanalyzing}
                        replyError={replyError}
                        onSubmitReply={() => void handleReanalyze()}
                      />
                    )}
                  </div>
                </section>
              </div>
            </main>
          )}
        </div>

        {/* Dedicated Print-Only Client-Ready Document */}
        {activeView === 'workspace' && session && readiness && (
          <PrintBriefDocument session={session} readiness={readiness} />
        )}

        {/* Architecture & AI-Assistance Transparency Footer */}
        <footer className="no-print border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 mt-auto">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-2.5 text-xs text-slate-500 dark:text-slate-400">
            <p className="leading-relaxed">
              <strong className="font-medium text-slate-700 dark:text-slate-200">
                Responsible AI &amp; Transparency:
              </strong>{' '}
              Quotes are verified verbatim against your source text via deterministic substring
              checks, never silently guessed. Always review interpretations and confirm final
              commercial scope directly with your client before sign-off.
            </p>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => setIsArchitectureOpen(true)}
                className="inline-flex items-center gap-1.5 font-medium text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 underline underline-offset-2 transition-colors whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                Architecture &amp; Disclosures
              </button>
              <button
                type="button"
                onClick={() => setIsResponsibleAiOpen(true)}
                className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-2 transition-colors whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                Responsible AI &amp; Limitations
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Slide-Over Saved Briefs Drawer */}
      <SavedBriefsDrawer
        isOpen={isSavedDrawerOpen}
        briefs={briefSummaries}
        activeBriefId={session?.id}
        onClose={() => setIsSavedDrawerOpen(false)}
        onOpenBrief={(id) => void handleOpenProject(id)}
        onDeleteBrief={(id) => void handleDeleteProject(id)}
        onNewBrief={resetToBlankWorkspace}
      />

      {/* Slide-Over WhatsApp Client Sync Drawer (alongside Workspace) */}
      {isWhatsAppDrawerOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="WhatsApp Client Sync drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsWhatsAppDrawerOpen(false);
          }}
        >
          <div className="w-full max-w-5xl h-full shadow-2xl overflow-hidden bg-slate-50 dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800">
            <WhatsAppTrackerPanel
              activeSession={session}
              briefSummaries={briefSummaries}
              isDrawerMode
              onCloseDrawer={() => setIsWhatsAppDrawerOpen(false)}
              onAnalyzeInboundAsNewBrief={(msg, name, phone) =>
                void handleAnalyzeWhatsAppInbound(msg, name, phone)
              }
              onMergeInboundAsReply={(msg, briefId) =>
                void handleMergeWhatsAppInboundReply(msg, briefId)
              }
              onOpenBriefById={(id) => {
                setIsWhatsAppDrawerOpen(false);
                void handleOpenProject(id);
              }}
              onShowToast={showToast}
            />
          </div>
        </div>
      )}

      {/* Modals */}
      <ClientReplyModal
        isOpen={isReplyModalOpen}
        replyText={replyText}
        onReplyTextChange={(val) => {
          setReplyText(val);
          if (replyError) setReplyError(null);
        }}
        isSubmitting={isReanalyzing}
        error={replyError}
        onClose={() => setIsReplyModalOpen(false)}
        onSubmit={() => void handleReanalyze()}
      />

      <ClearSessionModal
        isOpen={isClearModalOpen}
        hasUnsavedEdits={Boolean(session?.hasUnsavedEdits)}
        onCancel={() => setIsClearModalOpen(false)}
        onConfirm={handleConfirmClear}
      />

      <ArchitectureGuardrailsModal
        isOpen={isArchitectureOpen}
        guardrails={session?.guardrails}
        onClose={() => setIsArchitectureOpen(false)}
      />

      <ResponsibleAiModal
        isOpen={isResponsibleAiOpen}
        onClose={() => setIsResponsibleAiOpen(false)}
      />

      {/* Toast Confirmation */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-800 border border-slate-700 text-white px-4 py-2.5 text-xs sm:text-sm font-medium shadow-lg"
        >
          <Check className="w-4 h-4 text-[#10B981] shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
