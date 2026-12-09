import { useEffect } from 'react';
import { ArrowRight, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import type { BriefSummary } from '../types/brief';

interface SavedBriefsDrawerProps {
  isOpen: boolean;
  briefs: BriefSummary[];
  activeBriefId?: string;
  onClose: () => void;
  onOpenBrief: (id: string) => void;
  onDeleteBrief: (id: string) => void;
  onNewBrief: () => void;
}

export function SavedBriefsDrawer({
  isOpen,
  briefs,
  activeBriefId,
  onClose,
  onOpenBrief,
  onDeleteBrief,
  onNewBrief,
}: SavedBriefsDrawerProps) {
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
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/40 dark:bg-slate-950/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="saved-briefs-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="saved-briefs-drawer-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white"
            >
              Saved Briefs ({briefs.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Saved in your authenticated workspace with full v1 → v2 history.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Saved Briefs drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex items-center justify-between gap-2 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400">Zero demo data — only your real briefs</span>
          <button
            type="button"
            onClick={() => {
              onNewBrief();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Brief
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 pane-scroll">
          {briefs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-8 text-center space-y-2.5 mt-4">
              <FolderOpen className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
              <p className="font-display text-sm font-bold text-slate-900 dark:text-white">No saved briefs yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Paste a real client request in the workspace to generate and save your first
                evidence-backed project brief.
              </p>
            </div>
          ) : (
            briefs.map((brief) => {
              const isCurrent = brief.id === activeBriefId;
              const scoreColor =
                brief.readinessScore < 40
                  ? 'text-rose-700 dark:text-rose-400'
                  : brief.readinessScore <= 75
                  ? 'text-amber-800 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400';

              return (
                <div
                  key={brief.id}
                  className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                    isCurrent
                      ? 'border-indigo-300 dark:border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                          {brief.projectTitle}
                        </h3>
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                          v{brief.version}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className={`font-mono font-semibold ${scoreColor}`}>
                          {brief.readinessScore}% Ready
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {brief.confirmedCount} Confirmed · {brief.unclearCount} Unclear ·{' '}
                          {brief.missingCount} Missing
                        </span>
                      </div>
                      {(brief.clientName || brief.clientEmail) && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                          {[brief.clientName, brief.clientEmail].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {new Date(brief.updatedAt).toLocaleDateString()}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenBrief(brief.id);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap"
                      >
                        {isCurrent ? 'Viewing' : 'Open'}
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteBrief(brief.id)}
                        aria-label={`Delete brief "${brief.projectTitle}"`}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
