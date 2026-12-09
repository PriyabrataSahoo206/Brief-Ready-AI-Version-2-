import { useEffect, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Layers,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { GuardrailReport } from '../types/brief';
import { MAX_INPUT_CHARS } from '../utils/briefLogic';

interface ClientReplyModalProps {
  isOpen: boolean;
  replyText: string;
  onReplyTextChange: (val: string) => void;
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: () => void;
}

export function ClientReplyModal({
  isOpen,
  replyText,
  onReplyTextChange,
  isSubmitting,
  error,
  onClose,
  onSubmit,
}: ClientReplyModalProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    textareaRef.current?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const isOverLimit = replyText.length > MAX_INPUT_CHARS;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reply-modal-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MessageSquarePlus className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
            <h2 id="reply-modal-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
              Paste Client Reply (Update Brief to Next Version)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close Paste Client Reply modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="p-5 space-y-4"
        >
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Paste the client’s real reply to your clarification questions. BriefReady re-runs
            structured extraction and deterministic quote verification on the original request plus
            this reply, promoting answered{' '}
            <span className="font-mono text-xs text-slate-800 dark:text-slate-200">[To be confirmed]</span> items to
            Confirmed while preserving your manual edits.
          </p>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label htmlFor="client-reply-textarea" className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Client’s Reply Message
              </label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  isOverLimit ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {replyText.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()}
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="client-reply-textarea"
              value={replyText}
              onChange={(e) => onReplyTextChange(e.target.value)}
              disabled={isSubmitting}
              rows={8}
              placeholder="Paste the client's reply verbatim from email, WhatsApp, or Slack..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15 resize-y"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-rose-800 dark:text-rose-200"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={onSubmit}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-800 dark:text-rose-200 hover:text-rose-950 dark:hover:text-white underline whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                Retry
              </button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !replyText.trim() || isOverLimit}
              aria-busy={isSubmitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed transition-colors"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Updating Brief...
                </>
              ) : (
                'Update Brief & View Diff'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ClearSessionModalProps {
  isOpen: boolean;
  hasUnsavedEdits: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ClearSessionModal({
  isOpen,
  hasUnsavedEdits,
  onCancel,
  onConfirm,
}: ClearSessionModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id="clear-modal-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
            Start a new brief?
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-md"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {hasUnsavedEdits
            ? 'Your active brief is saved in your workspace. Starting a new brief will reset the editor to a clean blank input.'
            : 'Your current brief remains available in My Projects and the Saved Briefs drawer. Ready to reset the editor for a new client request?'}
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            Keep Working
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors"
          >
            New Blank Brief
          </button>
        </div>
      </div>
    </div>
  );
}

interface ArchitectureGuardrailsModalProps {
  isOpen: boolean;
  guardrails?: GuardrailReport;
  onClose: () => void;
}

export function ArchitectureGuardrailsModal({
  isOpen,
  guardrails,
  onClose,
}: ArchitectureGuardrailsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const hallucinationsBlocked =
    guardrails?.hallucinationsBlocked ?? guardrails?.demotedUnverifiedCount ?? 0;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/45 dark:bg-slate-950/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="architecture-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="architecture-modal-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white truncate"
              >
                Architecture &amp; Disclosures
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                BriefReady SaaS · Technical &amp; Submission Integrity Documentation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Architecture and Disclosures drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed pane-scroll flex-1">
          {guardrails && (
            <div
              data-testid="guardrail-live-summary"
              className="rounded-xl border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-indigo-950/30 p-4 space-y-2"
            >
              <div className="text-xs font-semibold text-indigo-900 dark:text-indigo-300">
                Active Brief Guardrail Verification Summary
              </div>
              <div className="grid grid-cols-3 gap-3 pt-1">
                <div>
                  <div className="font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {guardrails.verifiedQuoteCount}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">Verbatim Quotes Verified</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                    {hallucinationsBlocked}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">Hallucinations Blocked</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-bold text-amber-800 dark:text-amber-400 tabular-nums">
                    {guardrails.injectedVagueTermsCount}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">Vague Terms Caught by Code</div>
                </div>
              </div>
              {guardrails.detectedVagueTerms.length > 0 && (
                <p className="text-xs text-slate-600 dark:text-slate-400 pt-1 border-t border-indigo-200/60 dark:border-indigo-800/60">
                  Deterministic lexicon matches:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {guardrails.detectedVagueTerms.join(', ')}
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="space-y-4">
            {/* 01. Hybrid System Architecture */}
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0 mt-0.5">
                <Cpu className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  01. Hybrid Server-Side AI + Deterministic Architecture
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  Raw client messages are preprocessed (stripping email signatures and legal
                  disclaimers verbatim) and extracted server-side via Gemini structured JSON (
                  <span className="font-mono text-xs text-slate-800 dark:text-slate-200">responseSchema</span>) into{' '}
                  <strong>Confirmed</strong>, <strong>Unclear</strong>, and <strong>Missing</strong>{' '}
                  requirements, a strictly confirmed 8-section Draft Brief, Deliverables Checklist,
                  and blocking-order Client Questions.
                </p>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  Every Confirmed and Unclear item then passes a deterministic TypeScript verifier (
                  <span className="font-mono text-xs text-slate-800 dark:text-slate-200">
                    normalize(rawRequest).includes(normalize(quote))
                  </span>
                  ). Claims without an exact substring match are automatically demoted to Missing (
                  <span className="font-mono text-xs">To be confirmed</span>), guaranteeing{' '}
                  <strong>Code-Verified Quotes: 100%</strong>. Ambiguity and completeness scores
                  combine structured LLM classification with transparent heuristic scoring—not a
                  custom-trained ML model.
                </p>
              </div>
            </div>

            {/* 02. Core Workflow Capabilities */}
            <div className="flex items-start gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                <ScanSearch className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  02. Core Requirement Intelligence Modules
                </h3>
                <ul className="mt-1.5 list-disc pl-4 space-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <li>
                    <strong className="text-slate-800 dark:text-slate-100">Vague-Term Detector:</strong> Combines LLM
                    flagging with a deterministic regex scanner (
                    <span className="font-mono text-xs">
                      modern, quickly, fast, ASAP, soon, simple, clean, user-friendly, responsive,
                      affordable, standard, scalable, secure, etc.
                    </span>
                    ) highlighted inline directly inside the original request.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-100">Prioritised Client Questions:</strong>{' '}
                    Grouped strictly in blocking order (Scope → Timeline → Budget → Content),
                    inline-editable, reorderable, with one-click Copy Client Message and pre-filled{' '}
                    <span className="font-mono text-xs">mailto:</span>.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-100">Side-by-Side v1 → v2 Diff View:</strong>{' '}
                    Re-runs extraction + substring validation on{' '}
                    <span className="font-mono text-xs">rawRequest + clientReply</span> and displays
                    each promoted <span className="font-mono text-xs">To be confirmed</span> →{' '}
                    Confirmed field side by side with its verbatim reply quote.
                  </li>
                </ul>
              </div>
            </div>

            {/* 03. Authentication, Persistence & Open-Source Stack */}
            <div className="flex items-start gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  03. Authentication, Cloud Persistence &amp; Stack
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  BriefReady protects workspace routes behind verified 6-digit Email/SMS OTP
                  authentication and Google Sign-In, issuing HttpOnly session cookies. Google Gemini
                  (<span className="font-mono text-xs text-slate-800 dark:text-slate-200">@google/genai</span>) runs
                  strictly on the server so API credentials never reach browser JavaScript. Saved
                  projects and version snapshots persist in your authenticated server workspace and,
                  for Google users, synchronize with Firebase Cloud Firestore under strict
                  user-ownership security rules.
                </p>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">Open-source stack:</strong> React,
                  TypeScript, Express, Vite, Tailwind CSS, Firebase Auth &amp; Firestore,{' '}
                  <span className="font-mono">@google/genai</span>, and Lucide React.
                </p>
              </div>
            </div>

            {/* 04. Known Limitations & Submission Integrity Disclosure */}
            <div className="flex items-start gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  04. Known Limitations &amp; Responsible Use Disclosure
                </h3>
                <ul className="list-disc pl-4 space-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <li>
                    <strong className="text-slate-800 dark:text-slate-100">Human verification recommended:</strong>{' '}
                    BriefReady is an evidence-backed scoping aid. Unwritten verbal agreements,
                    external attachments (PDFs/Figma), compliance requirements, and final SOW
                    commercial terms must always be reviewed and confirmed by a human before
                    sign-off.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-100">Privacy guardrail:</strong> Do not paste
                    passwords, API keys, or confidential secrets into the request box.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-100">No simulated OTPs:</strong> Live email and
                    SMS verification requires configured SMTP/SendGrid or Twilio provider secrets on
                    the server.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors"
          >
            Close Drawer
          </button>
        </div>
      </aside>
    </div>
  );
}

interface ResponsibleAiModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ResponsibleAiModal({ isOpen, onClose }: ResponsibleAiModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="responsible-ai-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <h2
              id="responsible-ai-modal-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white"
            >
              Responsible AI &amp; Known Limitations
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Responsible AI modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed pane-scroll">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              01. Strict Zero-Assumption Architecture
            </h3>
            <p className="mt-1">
              BriefReady extracts evidence and flags ambiguity—never silently guessing facts. Every
              Confirmed or Unclear decision is verified against an exact verbatim substring from
              your pasted client text, and every unstated decision is explicitly marked{' '}
              <span className="font-mono text-xs text-slate-900 dark:text-slate-200">[To be confirmed]</span>.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              02. Human-in-the-Loop Editorial Authority
            </h3>
            <p className="mt-1">
              Every project brief section, deliverable checklist item, requirement audit label, and
              client question can be edited, reclassified, added, or removed inline before sharing.
              Your manual edits are protected automatically when applying a follow-up client reply.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              03. Server-Side AI, Session Security &amp; Scoring Transparency
            </h3>
            <p className="mt-1">
              Gemini extraction runs exclusively behind authenticated server endpoints—API secrets
              are never bundled into client assets or exposed in error logs. Ambiguity and project
              completeness indices are calculated from structured LLM classification combined with
              transparent deterministic rules, not an opaque custom-trained model.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              04. Known Limitations
            </h3>
            <ul className="mt-1.5 list-disc pl-5 space-y-1 text-slate-600 dark:text-slate-300">
              <li>
                Unwritten verbal agreements, implicit industry standards, and compliance obligations
                outside the pasted text still require experienced human review.
              </li>
              <li>
                External attachments, PDFs, and Figma files are not fetched automatically; paste any
                relevant written specs directly into the input area.
              </li>
              <li>
                BriefReady is a scoping and clarity aid—always review interpretations and confirm
                final commercial SOW terms directly with your client before sign-off.
              </li>
            </ul>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
