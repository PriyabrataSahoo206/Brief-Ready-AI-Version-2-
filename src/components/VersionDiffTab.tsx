import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  History,
  Loader2,
  MessageSquarePlus,
  Quote,
} from 'lucide-react';
import type { AuditItem, ReadinessSummary, VersionHistoryEntry } from '../types/brief';
import { MAX_INPUT_CHARS } from '../utils/briefLogic';

interface VersionDiffTabProps {
  version: number;
  readiness: ReadinessSummary;
  auditItems: AuditItem[];
  versionHistory: VersionHistoryEntry[];
  replyText: string;
  onReplyTextChange: (val: string) => void;
  isReanalyzing: boolean;
  replyError: string | null;
  onSubmitReply: () => void;
}

export function VersionDiffTab({
  version,
  readiness,
  auditItems,
  versionHistory,
  replyText,
  onReplyTextChange,
  isReanalyzing,
  replyError,
  onSubmitReply,
}: VersionDiffTabProps) {
  const isOverLimit = replyText.length > MAX_INPUT_CHARS;
  const stillUnclear = auditItems.filter((i) => i.status === 'UNCLEAR');
  const stillMissing = auditItems.filter((i) => i.status === 'MISSING');
  const latestDiff = versionHistory[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Inline Paste Client Reply -> Generate v2 Brief Form */}
      <section aria-label="Paste client reply to generate next brief version" className="space-y-3">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Paste Client Reply → Generate v{version + 1} Brief
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            Paste the client’s real follow-up reply below. BriefReady re-runs extraction and
            verbatim quote verification on the original request plus this reply, promoting newly
            answered <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">[To be confirmed]</span>{' '}
            fields to Confirmed while preserving your manual brief edits.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitReply();
          }}
          className="space-y-3"
          noValidate
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="inline-client-reply-input"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Client Reply Text
              </label>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  isOverLimit ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {replyText.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()}
              </span>
            </div>

            <textarea
              id="inline-client-reply-input"
              value={replyText}
              onChange={(e) => onReplyTextChange(e.target.value)}
              disabled={isReanalyzing}
              rows={5}
              placeholder="Paste the client's reply verbatim from email, Slack, or chat..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-slate-900 dark:focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-slate-900/10 disabled:opacity-60 resize-y"
            />
          </div>

          {replyError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{replyError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Runs securely on the server and saves version history automatically.
            </span>

            <button
              type="submit"
              disabled={isReanalyzing || isOverLimit}
              aria-busy={isReanalyzing}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              {isReanalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Re-running &amp; Generating v{version + 1} Brief...
                </>
              ) : (
                <>
                  <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
                  Re-run &amp; Generate v{version + 1} Brief
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Structured v1 -> v2 Diff View */}
      <section aria-label="Version diff history" className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" aria-hidden="true" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {latestDiff
                ? `v${latestDiff.fromVersion} → v${latestDiff.toVersion} Diff View`
                : 'v1 → v2 Diff View'}
            </h3>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Current: v{version} · {readiness.score}% readiness
          </span>
        </div>

        {versionHistory.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            No follow-up client reply has been applied yet. Once you send your clarification
            questions and paste the client’s response above, every promoted requirement, verbatim
            reply quote, and Readiness Score delta will appear here.
          </div>
        ) : (
          <div className="space-y-4" data-testid="version-diff-list">
            {versionHistory.map((entry) => {
              const hasScores =
                typeof entry.previousScore === 'number' && typeof entry.nextScore === 'number';
              const delta = hasScores ? (entry.nextScore ?? 0) - (entry.previousScore ?? 0) : 0;

              return (
                <div
                  key={`diff-v${entry.fromVersion}-v${entry.toVersion}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        v{entry.fromVersion} → v{entry.toVersion}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        {entry.changes.length}{' '}
                        {entry.changes.length === 1 ? 'change' : 'changes'} verified
                      </span>
                    </div>

                    {hasScores && (
                      <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                        <span className="text-slate-500 dark:text-slate-400">{entry.previousScore}%</span>
                        <ArrowRight className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">{entry.nextScore}%</span>
                        {delta !== 0 && (
                          <span
                            className={`text-[11px] font-semibold ${
                              delta > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            ({delta > 0 ? `+${delta}` : delta}%)
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {entry.changes.map((chg) => (
                      <li key={chg.id} className="p-4 space-y-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-[#10B981] shrink-0"
                            aria-hidden="true"
                          />
                          <span>{chg.fieldOrCategory}</span>
                        </div>

                        {/* Side-by-Side v1 (Before) -> v2 (After) Comparison */}
                        <div
                          data-testid="side-by-side-diff-row"
                          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                        >
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 px-3 py-2 space-y-0.5">
                            <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                              v{entry.fromVersion} — Before
                            </div>
                            <div className="text-xs text-slate-600 dark:text-slate-400 line-through decoration-slate-400 dark:decoration-slate-600">
                              {chg.previousState}
                            </div>
                          </div>

                          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/30 px-3 py-2 space-y-0.5">
                            <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                              v{entry.toVersion} — Confirmed
                            </div>
                            <div className="text-xs font-semibold text-emerald-950 dark:text-emerald-200">
                              {chg.newState}
                            </div>
                          </div>
                        </div>

                        {chg.evidenceQuote && (
                          <div className="flex items-start gap-1.5 text-xs text-slate-700 dark:text-slate-300 italic bg-emerald-50/35 dark:bg-emerald-950/25 border border-emerald-200/60 dark:border-emerald-800/50 rounded-md px-2.5 py-1.5">
                            <Quote
                              className="w-3 h-3 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>“{chg.evidenceQuote}”</span>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}

            {/* Remaining Unresolved Items Snapshot */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/30 dark:bg-amber-950/25 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
                    Still Unclear
                  </span>
                  <span className="font-mono tabular-nums">{stillUnclear.length}</span>
                </div>
                {stillUnclear.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">All vague terms resolved.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-amber-950 dark:text-amber-200">
                    {stillUnclear.map((item) => (
                      <li key={item.id} className="leading-snug">
                        · {item.requirement}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-rose-200/80 dark:border-rose-800/60 bg-rose-50/30 dark:bg-rose-950/25 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-rose-900 dark:text-rose-300">
                  <span className="inline-flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-[#F43F5E]" aria-hidden="true" />
                    Still Missing
                  </span>
                  <span className="font-mono tabular-nums">{stillMissing.length}</span>
                </div>
                {stillMissing.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">All missing decisions confirmed.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-rose-950 dark:text-rose-200">
                    {stillMissing.map((item) => (
                      <li key={item.id} className="leading-snug">
                        · {item.requirement}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
