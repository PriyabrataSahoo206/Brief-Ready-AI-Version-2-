import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCheck,
  History,
  Pencil,
  Printer,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { ReadinessSummary, VersionHistoryEntry } from '../types/brief';

interface ReadinessBannerProps {
  projectTitle: string;
  version: number;
  readiness: ReadinessSummary;
  ambiguityScore?: number;
  versionHistory: VersionHistoryEntry[];
  onRenameProject?: (nextTitle: string) => void;
  onCopyClientQuestions: () => void;
  onCopyBriefMarkdown: () => void;
  onDownloadMarkdown: () => void;
  onPrintPdf: () => void;
}

export function ReadinessBanner({
  projectTitle,
  version,
  readiness,
  ambiguityScore,
  versionHistory,
  onRenameProject,
  onCopyClientQuestions,
  onCopyBriefMarkdown,
  onDownloadMarkdown,
  onPrintPdf,
}: ReadinessBannerProps) {
  const [historyOpen, setHistoryOpen] = useState(true);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(projectTitle);

  const commitRename = () => {
    const clean = draftTitle.trim();
    if (clean && onRenameProject) {
      onRenameProject(clean);
    }
    setIsRenaming(false);
  };

  const bannerStyles =
    readiness.riskTier === 'high'
      ? {
          container:
            'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200',
          icon: <ShieldAlert className="w-5 h-5 text-[#F43F5E] shrink-0" aria-hidden="true" />,
          barColor: 'bg-[#F43F5E]',
          scoreColor: 'text-rose-700 dark:text-rose-400',
        }
      : readiness.riskTier === 'partial'
      ? {
          container:
            'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-200',
          icon: <AlertTriangle className="w-5 h-5 text-[#F59E0B] shrink-0" aria-hidden="true" />,
          barColor: 'bg-[#F59E0B]',
          scoreColor: 'text-amber-800 dark:text-amber-400',
        }
      : {
          container:
            'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-200',
          icon: <CheckCircle2 className="w-5 h-5 text-[#10B981] shrink-0" aria-hidden="true" />,
          barColor: 'bg-[#10B981]',
          scoreColor: 'text-emerald-700 dark:text-emerald-400',
        };

  return (
    <section className="no-print space-y-3" aria-label="Brief readiness summary and exports">
      {/* Top Workspace Title + One-Click Copy & Export Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          {isRenaming ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') setIsRenaming(false);
                }}
                autoFocus
                aria-label="Edit project title"
                className="rounded-lg border border-indigo-400 bg-white dark:bg-slate-800 px-3 py-1.5 text-lg font-display font-bold text-slate-900 dark:text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={commitRename}
                aria-label="Save project title"
                className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsRenaming(false)}
                aria-label="Cancel rename"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                {projectTitle}
              </h1>
              {onRenameProject && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftTitle(projectTitle);
                    setIsRenaming(true);
                  }}
                  title="Rename project"
                  aria-label="Rename project"
                  className="p-1 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Evidence-backed brief v{version} · Audited across {readiness.totalCount} scope decisions
            {typeof ambiguityScore === 'number' && (
              <> · Ambiguity Score: {ambiguityScore}/100</>
            )}
          </p>
        </div>

        {/* One-Click Copy & Export Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCopyClientQuestions}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            Copy Client Questions
          </button>
          <button
            type="button"
            onClick={onCopyBriefMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <FileCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Copy Full Brief &amp; Checklist
          </button>
          <button
            type="button"
            onClick={onDownloadMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Brief (.md)
          </button>
          <button
            type="button"
            onClick={onPrintPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print PDF
          </button>
        </div>
      </div>

      {/* Readiness Score & Risk Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Score + Progress */}
          <div className="flex items-center gap-4 shrink-0">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Project Completeness Score
              </div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span
                  data-testid="readiness-score"
                  className={`font-mono text-3xl font-semibold tabular-nums ${bannerStyles.scoreColor}`}
                >
                  {readiness.score}%
                </span>
                <div
                  className="w-28 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
                  aria-hidden="true"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${bannerStyles.barColor}`}
                    style={{ width: `${Math.max(4, readiness.score)}%` }}
                  />
                </div>
              </div>
            </div>

            <div
              className="h-10 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block"
              aria-hidden="true"
            />

            {/* Live Semantic Counter Summary */}
            <div
              data-testid="readiness-counts"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-medium tabular-nums"
            >
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <span className="font-mono font-semibold">{readiness.confirmedCount}</span>
                <span>Confirmed</span>
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-400">
                <span className="font-mono font-semibold">{readiness.unclearCount}</span>
                <span>Unclear</span>
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-400">
                <span className="font-mono font-semibold">{readiness.missingCount}</span>
                <span>Missing</span>
              </span>
            </div>
          </div>

          {/* Actionable Risk Banner */}
          <div
            role="status"
            data-testid="risk-banner"
            className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm font-semibold ${bannerStyles.container}`}
          >
            {bannerStyles.icon}
            <span>{readiness.bannerMessage}</span>
          </div>
        </div>
      </div>

      {/* Collapsible v1 -> v2 Change Audit Trail */}
      {versionHistory.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setHistoryOpen((prev) => !prev)}
            aria-expanded={historyOpen}
            className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <History
                className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0"
                aria-hidden="true"
              />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                v{versionHistory[0].fromVersion} → v{versionHistory[0].toVersion} Change Audit Trail
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ({versionHistory.reduce((sum, h) => sum + h.changes.length, 0)} updates recorded)
              </span>
            </div>
            {historyOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            )}
          </button>

          {historyOpen && (
            <div className="border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              {versionHistory.map((entry) => (
                <div
                  key={`v${entry.fromVersion}-v${entry.toVersion}`}
                  className="px-4 sm:px-5 py-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                      v{entry.fromVersion} → v{entry.toVersion}
                    </span>
                    <span className="text-xs text-slate-400">Updated from client reply</span>
                  </div>
                  <ul className="space-y-2">
                    {entry.changes.map((change) => (
                      <li
                        key={change.id}
                        className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2"
                      >
                        <span className="font-semibold text-slate-900 dark:text-white shrink-0">
                          {change.fieldOrCategory}:
                        </span>
                        <span className="text-slate-500 line-through">{change.previousState}</span>
                        <span className="text-slate-400" aria-hidden="true">
                          →
                        </span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                          {change.newState}
                        </span>
                        {change.evidenceQuote && (
                          <span className="text-xs text-slate-500 dark:text-slate-400 italic">
                            (“{change.evidenceQuote}”)
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
