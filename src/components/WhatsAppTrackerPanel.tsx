import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FilePlus2,
  GitCompareArrows,
  Link2,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import type { BriefSessionState, BriefSummary } from '../types/brief';
import { composeClientMessage } from '../utils/briefLogic';
import { COUNTRY_CODES, getBriefTrackingCode } from '../utils/contactValidation';
import {
  WhatsAppClientError,
  buildClientWaMeLink,
  clearWhatsAppRuntimeConfig,
  connectWhatsAppContact,
  fetchWhatsAppThreads,
  saveWhatsAppRuntimeConfig,
  sendWhatsAppClarifications,
  updateWhatsAppContact,
  type WhatsAppConnectionStatus,
  type WhatsAppMessageRecord,
  type WhatsAppThreadView,
} from '../services/whatsappClient';

interface WhatsAppTrackerPanelProps {
  activeSession: BriefSessionState | null;
  briefSummaries: BriefSummary[];
  isDrawerMode?: boolean;
  onCloseDrawer?: () => void;
  onAnalyzeInboundAsNewBrief: (rawMessage: string, contactName?: string, phoneE164?: string) => void;
  onMergeInboundAsReply: (rawMessage: string, targetBriefId?: string) => void;
  onOpenBriefById: (briefId: string) => void;
  onShowToast: (message: string) => void;
}

const POLL_INTERVAL_MS = 5000;

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'No messages yet';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatMessageClock(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WhatsAppTrackerPanel({
  activeSession,
  briefSummaries,
  isDrawerMode = false,
  onCloseDrawer,
  onAnalyzeInboundAsNewBrief,
  onMergeInboundAsReply,
  onOpenBriefById,
  onShowToast,
}: WhatsAppTrackerPanelProps) {
  const [status, setStatus] = useState<WhatsAppConnectionStatus | null>(null);
  const [threads, setThreads] = useState<WhatsAppThreadView[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Selected contact & search
  const [selectedWaId, setSelectedWaId] = useState<string | null>(null);
  const [contactQuery, setContactQuery] = useState('');

  // "+ Connect New Client Number" form state
  const [showAddContactForm, setShowAddContactForm] = useState(false);
  const [newDialCode, setNewDialCode] = useState('+1');
  const [newPhoneInput, setNewPhoneInput] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newLinkedBriefId, setNewLinkedBriefId] = useState<string>(activeSession?.id ?? '');
  const [isAddingContact, setIsAddingContact] = useState(false);
  const [addContactError, setAddContactError] = useState<string | null>(null);

  // Collapsible "WhatsApp API Connection" runtime override drawer
  const [showConnectionDrawer, setShowConnectionDrawer] = useState(false);
  const [overridePhoneId, setOverridePhoneId] = useState('');
  const [overrideAccessToken, setOverrideAccessToken] = useState('');
  const [overrideVerifyToken, setOverrideVerifyToken] = useState('');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // Outbound clarification composer
  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<{
    message: string;
    isOutside24h: boolean;
    waMeFallbackUrl?: string;
    metaErrorCode?: number;
  } | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const syncThreads = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setIsSyncing(true);
    try {
      const data = await fetchWhatsAppThreads();
      setStatus(data.status);
      setThreads(data.threads);
      setLastSyncedAt(data.syncedAt);
      setLoadError(null);
      setSelectedWaId((prev) => {
        if (prev && data.threads.some((t) => t.contact.waId === prev)) {
          return prev;
        }
        return data.threads[0]?.contact.waId ?? null;
      });
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to sync WhatsApp threads right now.'
      );
    } finally {
      setIsInitialLoading(false);
      if (!opts?.silent) setIsSyncing(false);
    }
  }, []);

  // Initial load + clean 5-second auto-poll while panel is open
  useEffect(() => {
    void syncThreads();
    const timer = window.setInterval(() => {
      void syncThreads({ silent: true });
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [syncThreads]);

  // Keep default linked brief synced with activeSession
  useEffect(() => {
    if (activeSession?.id) {
      setNewLinkedBriefId((prev) => prev || activeSession.id || '');
    }
  }, [activeSession?.id]);

  const filteredThreads = useMemo(() => {
    const q = contactQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => {
      const name = t.contact.profileName.toLowerCase();
      const phone = t.contact.phoneE164.toLowerCase();
      const code = (t.contact.linkedBriefCode || '').toLowerCase();
      return name.includes(q) || phone.includes(q) || code.includes(q);
    });
  }, [threads, contactQuery]);

  const activeThread = useMemo(
    () => threads.find((t) => t.contact.waId === selectedWaId) ?? null,
    [threads, selectedWaId]
  );

  // Scroll to newest message when switching thread or receiving new messages
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.contact.waId, activeThread?.messages.length]);

  const handleSelectContact = async (waId: string) => {
    setSelectedWaId(waId);
    setSendError(null);
    const target = threads.find((t) => t.contact.waId === waId);
    if (target && target.contact.unreadCount > 0) {
      try {
        const updated = await updateWhatsAppContact(waId, { markRead: true });
        setThreads((prev) =>
          prev.map((t) => (t.contact.waId === waId ? { ...t, contact: updated } : t))
        );
      } catch {
        // non-blocking
      }
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddContactError(null);
    if (!newPhoneInput.trim()) {
      setAddContactError('Enter the client’s real WhatsApp phone number.');
      return;
    }
    setIsAddingContact(true);
    try {
      const created = await connectWhatsAppContact({
        phone: newPhoneInput.trim(),
        countryDialCode: newPhoneInput.trim().startsWith('+') ? undefined : newDialCode,
        name: newContactName.trim(),
        briefId: newLinkedBriefId || null,
      });
      await syncThreads({ silent: true });
      setSelectedWaId(created.waId);
      setNewPhoneInput('');
      setNewContactName('');
      setShowAddContactForm(false);
      onShowToast(`Connected ${created.phoneE164} to WhatsApp Sync`);
    } catch (err) {
      setAddContactError(
        err instanceof Error ? err.message : 'Unable to connect client phone number.'
      );
    } finally {
      setIsAddingContact(false);
    }
  };

  const handleLinkBriefChange = async (nextBriefId: string) => {
    if (!activeThread) return;
    try {
      const updated = await updateWhatsAppContact(activeThread.contact.waId, {
        linkedBriefId: nextBriefId || null,
      });
      setThreads((prev) =>
        prev.map((t) =>
          t.contact.waId === activeThread.contact.waId ? { ...t, contact: updated } : t
        )
      );
      onShowToast(nextBriefId ? 'Linked contact to project brief' : 'Unlinked project brief');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to update brief link');
    }
  };

  const handleInsertActiveBriefQuestions = () => {
    if (!activeSession) return;
    const selectedQuestions = activeSession.questions.filter((q) => q.selected);
    const body = composeClientMessage(
      selectedQuestions.length > 0 ? selectedQuestions : activeSession.questions,
      'chat',
      activeSession.emailSubject,
      activeSession.projectTitle
    );
    const code = activeSession.id ? getBriefTrackingCode(activeSession.id) : null;
    const tagged = code && !body.includes(`[BriefReady #${code}]`)
      ? `[BriefReady #${code}]\n\n${body}`
      : body;
    setComposerText(tagged);
    setSendError(null);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    const body = composerText.trim();
    if (!body) {
      setSendError({
        message: 'Enter clarification questions or a message before sending.',
        isOutside24h: false,
      });
      return;
    }

    setIsSending(true);
    setSendError(null);
    const targetBriefId = activeThread.contact.linkedBriefId || activeSession?.id || null;

    try {
      await sendWhatsAppClarifications({
        to: activeThread.contact.phoneE164,
        message: body,
        briefId: targetBriefId,
        contactName: activeThread.contact.profileName || undefined,
      });
      setComposerText('');
      await syncThreads({ silent: true });
      onShowToast(`Sent via Meta WhatsApp Cloud API to ${activeThread.contact.phoneE164}`);
    } catch (err) {
      if (err instanceof WhatsAppClientError) {
        setSendError({
          message: err.message,
          isOutside24h: err.code === 'OUTSIDE_24H_WINDOW' || err.metaErrorCode === 131047,
          waMeFallbackUrl: err.waMeFallbackUrl,
          metaErrorCode: err.metaErrorCode,
        });
      } else {
        setSendError({
          message: err instanceof Error ? err.message : 'Failed to send WhatsApp message.',
          isOutside24h: false,
          waMeFallbackUrl: buildClientWaMeLink(activeThread.contact.waId, body),
        });
      }
      await syncThreads({ silent: true });
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveRuntimeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    if (!overridePhoneId.trim() && !overrideAccessToken.trim() && !overrideVerifyToken.trim()) {
      setConfigError('Enter at least one credential field to apply a runtime override.');
      return;
    }
    setIsSavingConfig(true);
    try {
      const nextStatus = await saveWhatsAppRuntimeConfig({
        phoneNumberId: overridePhoneId.trim() || undefined,
        accessToken: overrideAccessToken.trim() || undefined,
        verifyToken: overrideVerifyToken.trim() || undefined,
      });
      setStatus(nextStatus);
      setOverrideAccessToken('');
      onShowToast('Runtime Meta WhatsApp Cloud API settings applied');
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Invalid WhatsApp API credentials.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleClearRuntimeConfig = async () => {
    setIsSavingConfig(true);
    setConfigError(null);
    try {
      const nextStatus = await clearWhatsAppRuntimeConfig();
      setStatus(nextStatus);
      setOverridePhoneId('');
      setOverrideAccessToken('');
      setOverrideVerifyToken('');
      onShowToast('Cleared runtime override — using server environment variables');
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to reset override.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleCopyWebhookUrl = async () => {
    const url = status?.webhookCallbackUrl || `${window.location.origin}/api/webhooks/whatsapp`;
    try {
      await navigator.clipboard.writeText(url);
      onShowToast('Webhook callback URL copied');
    } catch {
      onShowToast('Copy the webhook URL directly from the field');
    }
  };

  const renderDeliveryStatus = (msg: WhatsAppMessageRecord) => {
    if (msg.direction === 'inbound') return null;
    if (msg.status === 'read') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 font-medium">
          <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Read
        </span>
      );
    }
    if (msg.status === 'delivered') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
          <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Delivered
        </span>
      );
    }
    if (msg.status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 dark:text-rose-400 font-medium">
          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
          Failed{msg.errorCode ? ` (${msg.errorCode})` : ''}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
        <Check className="w-3.5 h-3.5" aria-hidden="true" />
        Sent
      </span>
    );
  };

  const activeBriefForMerge =
    activeSession ??
    (activeThread?.contact.linkedBriefId
      ? briefSummaries.find((b) => b.id === activeThread.contact.linkedBriefId) ?? null
      : null);

  return (
    <div
      data-testid="whatsapp-tracker-panel"
      className={
        isDrawerMode
          ? 'flex flex-col h-full bg-slate-50 dark:bg-slate-950'
          : 'max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5'
      }
    >
      {/* Top Bar: Title, Connection Health, Auto-Refresh & API Settings Toggle */}
      <div
        className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          isDrawerMode
            ? 'px-5 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0'
            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4'
        }`}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1 sm:gap-2.5">
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              WhatsApp Client Sync
            </h1>
            <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            {status?.connected ? (
              <span
                data-testid="wa-connection-health"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
              >
                <span
                  className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0"
                  aria-hidden="true"
                />
                Meta Cloud API Connected
                {status.phoneNumberId && (
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 font-normal">
                    · ID {status.phoneNumberId}
                  </span>
                )}
              </span>
            ) : (
              <span
                data-testid="wa-connection-health"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-400"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Meta Cloud API Not Configured
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Graph API {status?.apiVersion ?? 'v25.0'}</span>
            <span aria-hidden="true">·</span>
            <span>Auto-syncs every 5s</span>
            {lastSyncedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Updated {formatMessageClock(lastSyncedAt)}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Isolated from Email OTP</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void syncThreads()}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Sync Now
          </button>

          <button
            type="button"
            aria-expanded={showConnectionDrawer}
            onClick={() => setShowConnectionDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
            WhatsApp API Connection
            {showConnectionDrawer ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>

          {isDrawerMode && onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Close WhatsApp Client Sync drawer"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible "WhatsApp API Connection" Settings Drawer */}
      {showConnectionDrawer && (
        <section
          aria-label="WhatsApp API Connection settings"
          className={`${
            isDrawerMode ? 'mx-5 mt-4' : ''
          } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Meta WhatsApp Cloud API Connection ({status?.apiVersion ?? 'v25.0'})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Reads <code className="font-mono">META_WA_ACCESS_TOKEN</code>,{' '}
                <code className="font-mono">META_WA_PHONE_NUMBER_ID</code>, and{' '}
                <code className="font-mono">META_WA_VERIFY_TOKEN</code> from server secrets. You
                may also set an optional in-memory runtime override below for preview testing.
              </p>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono shrink-0">
              Source: <strong className="text-slate-800 dark:text-slate-200">{status?.source ?? 'none'}</strong>
            </div>
          </div>

          {/* Webhook Callback URL Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-7 space-y-1.5">
              <label
                htmlFor="wa-webhook-url"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Meta Webhook Callback URL (register in Meta App Dashboard → WhatsApp → Configuration)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="wa-webhook-url"
                  type="text"
                  readOnly
                  value={
                    status?.webhookCallbackUrl ||
                    `${typeof window !== 'undefined' ? window.location.origin : ''}/api/webhooks/whatsapp`
                  }
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono text-xs text-slate-800 dark:text-slate-200"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyWebhookUrl()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy URL
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Current Server Status
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
                <span>
                  Token:{' '}
                  <strong
                    className={
                      status?.accessTokenConfigured
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {status?.accessTokenConfigured ? status.accessTokenPreview || 'Configured' : 'Missing'}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Phone ID:{' '}
                  <strong
                    className={
                      status?.phoneNumberId
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {status?.phoneNumberId || 'Missing'}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Verify Token:{' '}
                  <strong
                    className={
                      status?.verifyTokenConfigured
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {status?.verifyTokenConfigured ? 'Configured' : 'Missing'}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Optional Runtime Override Form */}
          <form onSubmit={(e) => void handleSaveRuntimeConfig(e)} className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="wa-override-phone-id"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Phone Number ID (Runtime Override)
                </label>
                <input
                  id="wa-override-phone-id"
                  type="text"
                  inputMode="numeric"
                  placeholder="e.g. 582910473620194"
                  value={overridePhoneId}
                  onChange={(e) => setOverridePhoneId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="wa-override-access-token"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Meta Access Token (Runtime Override)
                </label>
                <input
                  id="wa-override-access-token"
                  type="password"
                  autoComplete="off"
                  placeholder="EAA..."
                  value={overrideAccessToken}
                  onChange={(e) => setOverrideAccessToken(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="wa-override-verify-token"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Webhook Verify Token (Runtime Override)
                </label>
                <input
                  id="wa-override-verify-token"
                  type="text"
                  autoComplete="off"
                  placeholder="Your Meta verify token"
                  value={overrideVerifyToken}
                  onChange={(e) => setOverrideVerifyToken(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
                />
              </div>
            </div>

            {configError && (
              <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                {configError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={isSavingConfig}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors"
              >
                {isSavingConfig ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Apply Runtime Override
              </button>

              {status?.hasRuntimeOverride && (
                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={() => void handleClearRuntimeConfig()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  Reset to Environment Secrets
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      {/* Clean Configuration Prompt when Meta credentials are not configured (Zero Mock Data) */}
      {!isInitialLoading && status && !status.connected && !showConnectionDrawer && (
        <div
          role="region"
          aria-label="Meta WhatsApp Cloud API setup notice"
          className={`${
            isDrawerMode ? 'mx-5 mt-4' : ''
          } rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
        >
          <div className="space-y-0.5 text-xs text-amber-950 dark:text-amber-200">
            <p className="font-semibold">
              Connect your Meta WhatsApp Cloud API credentials to send live messages and auto-sync
              webhooks.
            </p>
            <p className="text-amber-900/80 dark:text-amber-300/80">
              Missing: <span className="font-mono">{status.missingFields.join(', ')}</span>. Set
              them in Settings → Secrets or use the collapsible WhatsApp API Connection drawer for
              preview testing. No simulated messages are ever fabricated.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowConnectionDrawer(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-amber-900 dark:bg-amber-600 text-white hover:bg-amber-800 dark:hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
            Configure Connection
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className={`${
            isDrawerMode ? 'mx-5 mt-4' : ''
          } rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-200`}
        >
          {loadError}
        </div>
      )}

      {/* Main 2-Column Split: Contact Auto-Discovery Sidebar + Live Conversation & Dispatcher */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-12 gap-4 ${
          isDrawerMode ? 'flex-1 min-h-0 p-5 overflow-hidden' : 'min-h-[620px]'
        }`}
      >
        {/* LEFT COLUMN (4 cols): Contact Auto-Discovery Sidebar */}
        <aside
          aria-label="WhatsApp contacts directory"
          className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col min-h-[360px] max-h-[720px] overflow-hidden"
        >
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                  Client Contacts
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {threads.length} real {threads.length === 1 ? 'contact' : 'contacts'} synced
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddContactForm((v) => !v);
                  setAddContactError(null);
                }}
                aria-expanded={showAddContactForm}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Connect Number
              </button>
            </div>

            {/* "+ Connect New Client Number" Form */}
            {showAddContactForm && (
              <form
                onSubmit={(e) => void handleAddContact(e)}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2.5"
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  Connect New Client Number
                </div>

                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-5">
                    <label htmlFor="wa-new-dial" className="sr-only">
                      Country code
                    </label>
                    <select
                      id="wa-new-dial"
                      value={newDialCode}
                      onChange={(e) => setNewDialCode(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-white"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.dialCode}>
                          {c.code} {c.dialCode}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-7">
                    <label htmlFor="wa-new-phone" className="sr-only">
                      Client WhatsApp phone number
                    </label>
                    <input
                      id="wa-new-phone"
                      type="tel"
                      placeholder="4155552671 or +1..."
                      value={newPhoneInput}
                      onChange={(e) => setNewPhoneInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="wa-new-name" className="sr-only">
                    Client name (optional)
                  </label>
                  <input
                    id="wa-new-name"
                    type="text"
                    placeholder="Client name (optional)"
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none"
                  />
                </div>

                {briefSummaries.length > 0 && (
                  <div>
                    <label htmlFor="wa-new-brief" className="sr-only">
                      Link to project brief
                    </label>
                    <select
                      id="wa-new-brief"
                      value={newLinkedBriefId}
                      onChange={(e) => setNewLinkedBriefId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="">No linked brief yet</option>
                      {briefSummaries.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.projectTitle} ({getBriefTrackingCode(b.id)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {addContactError && (
                  <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                    {addContactError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddContactForm(false)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isAddingContact}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-60"
                  >
                    {isAddingContact && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                    Add Client
                  </button>
                </div>
              </form>
            )}

            {/* Search Filter */}
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search WhatsApp contacts"
                placeholder="Search by name, phone, or Brief ID..."
                value={contactQuery}
                onChange={(e) => setContactQuery(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Contacts List */}
          <div className="flex-1 overflow-y-auto pane-scroll divide-y divide-slate-100 dark:divide-slate-800">
            {isInitialLoading ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-indigo-600" aria-hidden="true" />
                <span>Checking WhatsApp Cloud threads...</span>
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                  <MessageCircle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {threads.length === 0
                      ? 'No WhatsApp contacts synced yet'
                      : 'No matching contacts'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {threads.length === 0
                      ? 'Contacts appear automatically when real clients message your connected WhatsApp Business webhook, or when you add a client number above.'
                      : 'Try searching by E.164 phone number, WhatsApp profile name, or BR tracking code.'}
                  </p>
                </div>
                {threads.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAddContactForm(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Connect New Client Number
                  </button>
                )}
              </div>
            ) : (
              filteredThreads.map(({ contact, messages }) => {
                const isSelected = contact.waId === selectedWaId;
                const displayName = contact.profileName || contact.phoneE164;
                return (
                  <button
                    key={contact.waId}
                    type="button"
                    onClick={() => void handleSelectContact(contact.waId)}
                    className={`w-full text-left px-4 py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-indigo-600 ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {displayName}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                        {formatRelativeTime(contact.lastMessageAt)}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>{contact.phoneE164}</span>
                      {contact.linkedBriefCode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-indigo-700 dark:text-indigo-400 font-semibold">
                            #{contact.linkedBriefCode}
                          </span>
                        </>
                      )}
                      {contact.unreadCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            {contact.unreadCount} new
                          </span>
                        </>
                      )}
                    </div>

                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 truncate">
                      {contact.lastMessagePreview ||
                        (messages.length === 0
                          ? 'Ready to dispatch clarification questions'
                          : messages[messages.length - 1].body)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT COLUMN (8 cols): Live Conversation Thread & Clarification Dispatcher */}
        <section
          aria-label="WhatsApp conversation thread"
          className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col min-h-[460px] max-h-[720px] overflow-hidden"
        >
          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
                <Phone className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Select or connect a client WhatsApp thread
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Inbound WhatsApp client requests can be analyzed directly as a new v1 BriefReady
                  audit, or merged as a client reply to auto-upgrade your active brief from v1 to v2
                  with verbatim quote verification.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Selected Contact Header & Brief Linker */}
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                      {activeThread.contact.profileName || activeThread.contact.phoneE164}
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {activeThread.contact.phoneE164}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {activeThread.messages.length}{' '}
                    {activeThread.messages.length === 1 ? 'message' : 'messages'} in thread
                    {activeThread.contact.linkedBriefCode
                      ? ` · Auto-syncing replies to #${activeThread.contact.linkedBriefCode}`
                      : ' · Link a brief below to auto-upgrade replies to v2'}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <label htmlFor="wa-thread-brief-link" className="sr-only">
                    Linked project brief
                  </label>
                  <select
                    id="wa-thread-brief-link"
                    value={activeThread.contact.linkedBriefId ?? ''}
                    onChange={(e) => void handleLinkBriefChange(e.target.value)}
                    className="max-w-[240px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:border-indigo-600 focus:outline-none"
                  >
                    <option value="">Link to project brief...</option>
                    {briefSummaries.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.projectTitle} (#{getBriefTrackingCode(b.id)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Chronological Messages Area */}
              <div className="flex-1 overflow-y-auto pane-scroll p-5 space-y-4 bg-slate-50/50 dark:bg-slate-950/40">
                {activeThread.messages.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-center space-y-2">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      No messages exchanged with {activeThread.contact.phoneE164} yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Send your prioritized clarification questions below, or wait for the client to
                      message your connected WhatsApp Business number.
                    </p>
                  </div>
                ) : (
                  activeThread.messages.map((msg) => {
                    const isInbound = msg.direction === 'inbound';
                    return (
                      <article
                        key={msg.id}
                        className={`flex flex-col ${isInbound ? 'items-start' : 'items-end'}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-xl border px-4 py-3 space-y-2.5 ${
                            isInbound
                              ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                              : 'bg-indigo-50/70 dark:bg-indigo-950/50 border-indigo-200/80 dark:border-indigo-800/70 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {isInbound
                                ? activeThread.contact.profileName || activeThread.contact.phoneE164
                                : 'You (WhatsApp Cloud API)'}
                            </span>
                            <div className="flex items-center gap-2 font-mono tabular-nums">
                              <span>{formatMessageClock(msg.timestamp)}</span>
                              {renderDeliveryStatus(msg)}
                            </div>
                          </div>

                          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {msg.body}
                          </p>

                          {msg.status === 'failed' && msg.errorMessage && (
                            <p className="text-xs text-rose-700 dark:text-rose-400">
                              Delivery error: {msg.errorMessage}
                            </p>
                          )}

                          {/* Auto-Sync v2 Confirmation Row */}
                          {isInbound && msg.autoSyncStatus === 'synced' && msg.autoSyncedBriefId && (
                            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                              <span className="inline-flex items-center gap-1.5 font-semibold">
                                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                Auto-synced to Brief v{msg.autoSyncedVersion ?? 2}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenBriefById(msg.autoSyncedBriefId!)}
                                className="font-semibold underline underline-offset-2 hover:text-emerald-900 dark:hover:text-emerald-300"
                              >
                                Open Brief v{msg.autoSyncedVersion ?? 2}
                              </button>
                            </div>
                          )}

                          {/* One-Click Import Actions on every Inbound Client Message */}
                          {isInbound && (
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  onAnalyzeInboundAsNewBrief(
                                    msg.body,
                                    activeThread.contact.profileName,
                                    activeThread.contact.phoneE164
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-500 transition-colors whitespace-nowrap"
                              >
                                <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Analyze as New Brief (v1)
                              </button>

                              {activeBriefForMerge && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onMergeInboundAsReply(
                                      msg.body,
                                      activeSession?.id ||
                                        activeThread.contact.linkedBriefId ||
                                        undefined
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors whitespace-nowrap"
                                >
                                  <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
                                  Merge as Client Reply (v1 → v2)
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
                <div ref={threadEndRef} />
              </div>

              {/* Outbound Clarification Dispatcher Composer */}
              <form
                onSubmit={(e) => void handleSendMessage(e)}
                className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 shrink-0"
              >
                {/* Quick Insert Active Brief Questions Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {activeThread.contact.linkedBriefCode ? (
                      <span>
                        Tagged automatically with{' '}
                        <code className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          [BriefReady #{activeThread.contact.linkedBriefCode}]
                        </code>
                      </span>
                    ) : activeSession?.id ? (
                      <span>
                        Active brief tag{' '}
                        <code className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          [BriefReady #{getBriefTrackingCode(activeSession.id)}]
                        </code>{' '}
                        will be attached
                      </span>
                    ) : (
                      <span>Dispatch a direct WhatsApp Cloud API message</span>
                    )}
                  </div>

                  {activeSession && activeSession.questions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleInsertActiveBriefQuestions}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 underline underline-offset-2 whitespace-nowrap"
                    >
                      Insert Active Brief Questions ({activeSession.questions.filter((q) => q.selected).length})
                    </button>
                  )}
                </div>

                {/* Error & Outside-24h-Window (131047) Fallback Callout */}
                {sendError && (
                  <div
                    role="alert"
                    className={`rounded-lg border p-3 text-xs space-y-2 ${
                      sendError.isOutside24h
                        ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200'
                        : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                    }`}
                  >
                    <p className="font-medium leading-relaxed">{sendError.message}</p>
                    {sendError.waMeFallbackUrl && (
                      <div className="flex flex-wrap items-center gap-3 pt-0.5">
                        <a
                          href={sendError.waMeFallbackUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          Open in WhatsApp (wa.me fallback)
                        </a>
                        {sendError.isOutside24h && (
                          <span className="text-[11px] opacity-85">
                            Once the client replies, the 24-hour Cloud API window re-opens
                            automatically.
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <label htmlFor="wa-composer-textarea" className="sr-only">
                    WhatsApp clarification message
                  </label>
                  <textarea
                    id="wa-composer-textarea"
                    rows={3}
                    placeholder="Type prioritized clarification questions or click 'Insert Active Brief Questions' above..."
                    value={composerText}
                    onChange={(e) => {
                      setComposerText(e.target.value);
                      if (sendError) setSendError(null);
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15 resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {composerText.trim() ? (
                      <a
                        href={buildClientWaMeLink(activeThread.contact.waId, composerText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-2 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        Open wa.me link
                      </a>
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        Dispatches via Graph API v25.0
                      </span>
                    )}

                    <button
                      type="submit"
                      disabled={isSending || !composerText.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                    >
                      {isSending ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      Send via WhatsApp Cloud API
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
