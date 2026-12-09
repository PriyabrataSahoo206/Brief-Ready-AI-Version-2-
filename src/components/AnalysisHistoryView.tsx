import { ArrowRight, CheckCircle2, History, Layers } from 'lucide-react';
import type { BriefSummary } from '../types/brief';

interface AnalysisHistoryViewProps {
  projects: BriefSummary[];
  onOpenProject: (id: string) => void;
}

export function AnalysisHistoryView({ projects, onOpenProject }: AnalysisHistoryViewProps) {
  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          AI Analysis History
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          Chronological record of every requirement audit, ambiguity score, completeness index, and
          v1→v2 client reply revision.
        </p>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <History className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
          <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
            No analysis runs recorded yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Analyze a client project request to log requirement classification and completeness
            metrics here.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Project</th>
                  <th className="py-3 px-4">Version</th>
                  <th className="py-3 px-4">Completeness</th>
                  <th className="py-3 px-4">Ambiguity</th>
                  <th className="py-3 px-4">Breakdown</th>
                  <th className="py-3 px-4">Last Analyzed</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                {projects.map((proj) => {
                  const scoreTone =
                    proj.readinessScore < 40
                      ? 'text-rose-700 dark:text-rose-400'
                      : proj.readinessScore <= 75
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400';

                  return (
                    <tr
                      key={proj.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-white max-w-xs truncate">
                        {proj.projectTitle}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />v
                          {proj.version}
                        </span>
                      </td>
                      <td className={`py-3.5 px-4 font-mono font-bold tabular-nums ${scoreTone}`}>
                        {proj.readinessScore}%
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                        {typeof proj.ambiguityScore === 'number'
                          ? `${proj.ambiguityScore}/100`
                          : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          {proj.confirmedCount}C
                        </span>{' '}
                        · {proj.unclearCount}U · {proj.missingCount}M
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(proj.updatedAt).toLocaleString([], {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenProject(proj.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                        >
                          Inspect
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </main>
  );
}
