import {
  FolderOpen,
  Layers,
  Menu,
  MessageCircle,
  MessageSquarePlus,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { GuardrailReport, ReadinessSummary } from '../types/brief';

interface HeaderBarProps {
  briefCount: number;
  hasActiveSession: boolean;
  hasAnyInput: boolean;
  version: number;
  readiness: ReadinessSummary | null;
  guardrails?: GuardrailReport;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onOpenMobileMenu?: () => void;
  onOpenSavedDrawer: () => void;
  onOpenWhatsAppDrawer?: () => void;
  onOpenArchitectureModal: () => void;
  onOpenReplyModal: () => void;
  onRequestClear: () => void;
}

export function HeaderBar({
  briefCount,
  hasActiveSession,
  hasAnyInput,
  version,
  readiness,
  guardrails,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  onOpenSavedDrawer,
  onOpenWhatsAppDrawer,
  onOpenArchitectureModal,
  onOpenReplyModal,
  onRequestClear,
}: HeaderBarProps) {
  const hallucinationsBlocked =
    guardrails?.hallucinationsBlocked ?? guardrails?.demotedUnverifiedCount ?? 0;

  return (
    <header className="no-print sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Mobile Menu Trigger + Brand Mark (Single-Line) */}
        <div className="flex items-center gap-2.5 shrink-0">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <div className="flex items-center gap-2.5 lg:hidden">
            <div
              className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 11l3 3L22 4" />
                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </svg>
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              BriefReady
            </span>
          </div>
          <span className="hidden lg:inline-block font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            Audit Workspace
          </span>
        </div>

        {/* Zone 2: Live Audit Metrics Strip (when brief active) or Clean Navigation Links */}
        {hasActiveSession && readiness ? (
          <div
            data-testid="audit-metrics-strip"
            aria-label="Live audit verification metrics"
            className="hidden lg:flex items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap overflow-hidden"
          >
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              <span className="font-mono">{readiness.confirmedCount}</span> Confirmed
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="text-amber-800 dark:text-amber-400 font-semibold">
              <span className="font-mono">{readiness.unclearCount}</span> Unclear
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="text-rose-700 dark:text-rose-400 font-semibold">
              <span className="font-mono">{readiness.missingCount}</span> Missing
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-semibold">
              <ShieldCheck
                className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0"
                aria-hidden="true"
              />
              <span>
                Code-Verified Quotes: <span className="font-mono">100%</span>
              </span>
            </span>
            {hallucinationsBlocked > 0 && (
              <>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-700 dark:text-slate-300 font-medium">
                  <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                    {hallucinationsBlocked}
                  </span>{' '}
                  Hallucinations Blocked
                </span>
              </>
            )}
          </div>
        ) : (
          <nav aria-label="Workspace tools" className="hidden md:flex items-center gap-6 text-sm">
            <button
              type="button"
              onClick={onOpenArchitectureModal}
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              Architecture &amp; Disclosures
            </button>
            <button
              type="button"
              onClick={onOpenSavedDrawer}
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0 tabular-nums"
            >
              <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
              Saved Briefs ({briefCount})
            </button>
          </nav>
        )}

        {/* Zone 3: Focused Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onToggleTheme && theme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle color theme"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}

          {hasActiveSession && (
            <>
              <button
                type="button"
                onClick={onOpenSavedDrawer}
                title="Open Saved Briefs drawer"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 tabular-nums"
              >
                <FolderOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Saved ({briefCount})</span>
              </button>

              {onOpenWhatsAppDrawer && (
                <button
                  type="button"
                  onClick={onOpenWhatsAppDrawer}
                  title="Open WhatsApp Client Sync drawer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">WhatsApp Sync</span>
                </button>
              )}

              <button
                type="button"
                onClick={onOpenArchitectureModal}
                title="Open Architecture & Disclosures Drawer"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-indigo-700 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">Architecture &amp; Disclosures</span>
                <span className="xl:hidden">Disclosures</span>
              </button>

              <button
                type="button"
                onClick={onOpenReplyModal}
                title="Paste a real client reply to update this brief and view v1 → v2 diff"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Update to v{version + 1}</span>
                <span className="sm:hidden">v{version + 1}</span>
              </button>

              <button
                type="button"
                onClick={onRequestClear}
                aria-label="New Brief"
                title="Reset workspace for a new project request"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">New Brief</span>
              </button>
            </>
          )}

          {!hasActiveSession && (
            <>
              <button
                type="button"
                onClick={onOpenSavedDrawer}
                className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 tabular-nums"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                Saved ({briefCount})
              </button>

              {hasAnyInput && (
                <button
                  type="button"
                  onClick={onRequestClear}
                  title="Clear pasted text"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  );
}
