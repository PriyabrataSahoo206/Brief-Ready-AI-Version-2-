import { useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Lightbulb,
  ShieldCheck,
} from 'lucide-react';
import type { AuditItem, MlAnalysisReport, ReadinessSummary } from '../types/brief';

interface AiAnalysisSummaryPanelProps {
  readiness: ReadinessSummary;
  mlAnalysis: MlAnalysisReport;
  auditItems: AuditItem[];
  questionsRemaining: number;
  onHighlightTerm?: (phrase: string) => void;
}

export function AiAnalysisSummaryPanel({
  readiness,
  mlAnalysis,
  auditItems,
  questionsRemaining,
  onHighlightTerm,
}: AiAnalysisSummaryPanelProps) {
  const [expanded, setExpanded] = useState(false);

  const ambiguityTone =
    mlAnalysis.ambiguityLevel === 'High'
      ? 'text-rose-700 dark:text-rose-400'
      : mlAnalysis.ambiguityLevel === 'Moderate'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-emerald-700 dark:text-emerald-400';

  const matchingAuditByPhrase = (phrase: string): AuditItem | undefined => {
    const lower = phrase.toLowerCase();
    return auditItems.find(
      (item) =>
        item.flaggedPhrase?.toLowerCase() === lower ||
        item.verbatimQuote?.toLowerCase().includes(lower)
    );
  };

  return (
    <section
      aria-label="AI and ML Analysis Transparency Summary"
      data-testid="ai-analysis-summary-panel"
      className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      {/* Compact Always-Visible Summary Strip */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BrainCircuit
            className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
              AI Intelligence &amp; Completeness Summary
            </span>
            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400 hidden md:inline">
              {readiness.totalCount} total requirements · Ambiguity{' '}
              <strong className={`font-mono ${ambiguityTone}`}>
                {mlAnalysis.ambiguityScore}/100 ({mlAnalysis.ambiguityLevel})
              </strong>{' '}
              · {questionsRemaining} critical questions remaining
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
            {mlAnalysis.missingDimensionsMatrix.filter((d) => d.status === 'MISSING').length}/11
            checklist gaps
          </span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-5">
          {/* Top Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Detected
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {readiness.totalCount}
              </div>
            </div>
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/30 p-3">
              <div className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                Confirmed
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {readiness.confirmedCount}
              </div>
            </div>
            <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/30 p-3">
              <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                Unclear
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                {readiness.unclearCount}
              </div>
            </div>
            <div className="rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50/40 dark:bg-rose-950/30 p-3">
              <div className="text-[11px] font-medium text-rose-800 dark:text-rose-300">
                Missing
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                {readiness.missingCount}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Ambiguity Score
              </div>
              <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${ambiguityTone}`}>
                {mlAnalysis.ambiguityScore}/100
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Open Questions
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-indigo-700 dark:text-indigo-400 tabular-nums">
                {questionsRemaining}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Ambiguity Explanation + Flagged Terms */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                B. Ambiguity Detection Model ({mlAnalysis.ambiguityLevel})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {mlAnalysis.ambiguityExplanation}
              </p>
              {mlAnalysis.flaggedTerms.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {mlAnalysis.flaggedTerms.map((term) => {
                    const matched = matchingAuditByPhrase(term);
                    return (
                      <button
                        key={term}
                        type="button"
                        onClick={() => onHighlightTerm?.(matched?.verbatimQuote || term)}
                        className="rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
                      >
                        “{term}”
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Category Breakdown */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                A. Requirement Classification Breakdown
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {mlAnalysis.categoryBreakdown.map((cat) => (
                  <div
                    key={cat.category}
                    className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 px-2.5 py-2 text-xs"
                  >
                    <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {cat.category}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {cat.confirmed}C · {cat.unclear}U · {cat.missing}M
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 11-Point Missing Critical Information Matrix */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                C. Missing Information Audit (11 Critical Project Dimensions)
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Audit checklist only — never treated as confirmed client scope
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {mlAnalysis.missingDimensionsMatrix.map((dim) => {
                const icon =
                  dim.status === 'CONFIRMED' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                  ) : dim.status === 'UNCLEAR' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" aria-hidden="true" />
                  ) : (
                    <HelpCircle className="w-3.5 h-3.5 text-[#F43F5E] shrink-0" aria-hidden="true" />
                  );

                return (
                  <div
                    key={dim.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 font-medium text-slate-800 dark:text-slate-200 truncate">
                      {icon}
                      <span className="truncate">{dim.label}</span>
                    </span>
                    <span className="font-mono text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 shrink-0">
                      {dim.status}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* E. AI Recommendation Engine */}
          {mlAnalysis.recommendations.length > 0 && (
            <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/30 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300">
                <Lightbulb className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                E. Top Blocking Decisions to Resolve Before Quoting
              </div>
              <ul className="space-y-2">
                {mlAnalysis.recommendations.map((rec) => (
                  <li
                    key={rec.id}
                    className="rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900/60 px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {rec.title}
                      </span>
                      <span className="font-mono text-[10px] font-semibold uppercase text-rose-700 dark:text-rose-400">
                        {rec.priority} Priority
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{rec.action}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Completeness Disclaimer & Methodology Transparency */}
          <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong className="text-slate-800 dark:text-white">Transparency Note:</strong>{' '}
              {mlAnalysis.completenessBreakdown.disclaimer} {mlAnalysis.methodologyNote}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
