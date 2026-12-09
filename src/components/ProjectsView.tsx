import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Download,
  FilePlus2,
  FolderOpen,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BriefSummary } from '../types/brief';

type StatusFilter = 'all' | 'high_risk' | 'partial' | 'ready';

interface ProjectsViewProps {
  projects: BriefSummary[];
  onCreateNewBrief: () => void;
  onOpenProject: (id: string) => void;
  onRenameProject: (id: string, nextTitle: string) => Promise<void> | void;
  onDownloadProject: (id: string) => Promise<void> | void;
  onDeleteProject: (id: string) => Promise<void> | void;
}

export function ProjectsView({
  projects,
  onCreateNewBrief,
  onOpenProject,
  onRenameProject,
  onDownloadProject,
  onDeleteProject,
}: ProjectsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((proj) => {
      const derivedStatus =
        proj.status ||
        (proj.readinessScore < 40 ? 'high_risk' : proj.readinessScore <= 75 ? 'partial' : 'ready');
      if (statusFilter !== 'all' && derivedStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        proj.projectTitle.toLowerCase().includes(q) ||
        proj.clientName.toLowerCase().includes(q) ||
        proj.clientEmail.toLowerCase().includes(q)
      );
    });
  }, [projects, searchQuery, statusFilter]);

  const commitRename = async (id: string) => {
    const clean = draftTitle.trim();
    if (clean) {
      await onRenameProject(id, clean);
    }
    setEditingId(null);
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            My Projects ({projects.length})
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Search, rename, reopen, export, or delete any saved client project brief.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNewBrief}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="w-4 h-4" aria-hidden="true" />
          New Brief
        </button>
      </div>

      {/* Search & Status Filter Controls */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by project title or client..."
            aria-label="Search saved projects"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3.5 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none"
          />
        </div>

        <div
          role="group"
          aria-label="Filter projects by readiness tier"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
        >
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'high_risk', label: 'High Risk' },
              { key: 'partial', label: 'Partial' },
              { key: 'ready', label: 'Ready' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === tab.key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2.5">
          <FolderOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
          <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
            No matching projects found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Adjust your search filter or create a new zero-assumption brief.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((proj) => {
            const isEditing = editingId === proj.id;
            const scoreClass =
              proj.readinessScore < 40
                ? 'text-rose-700 dark:text-rose-400'
                : proj.readinessScore <= 75
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400';

            return (
              <article
                key={proj.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename(proj.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          className="flex-1 rounded-lg border border-indigo-400 bg-white dark:bg-slate-800 px-2.5 py-1 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void commitRename(proj.id)}
                          aria-label="Save name"
                          className="p-1.5 rounded-md bg-emerald-600 text-white"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="Cancel"
                          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-white line-clamp-2">
                        {proj.projectTitle}
                      </h2>
                    )}
                    <span className="font-mono text-xs text-slate-400 shrink-0">
                      v{proj.version}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                    <span className={`font-mono font-bold ${scoreClass}`}>
                      {proj.readinessScore}% Completeness
                    </span>
                    {typeof proj.ambiguityScore === 'number' && (
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        Ambiguity {proj.ambiguityScore}/100
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {proj.confirmedCount} Confirmed · {proj.unclearCount} Unclear ·{' '}
                    {proj.missingCount} Missing
                  </div>

                  {(proj.clientName || proj.clientEmail) && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      Client: {[proj.clientName, proj.clientEmail].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {new Date(proj.updatedAt).toLocaleDateString()}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors"
                    >
                      Open
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(proj.id);
                        setDraftTitle(proj.projectTitle);
                      }}
                      title="Rename project"
                      aria-label={`Rename ${proj.projectTitle}`}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDownloadProject(proj.id)}
                      title="Export Markdown"
                      aria-label={`Export ${proj.projectTitle}`}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteProject(proj.id)}
                      title="Delete project"
                      aria-label={`Delete ${proj.projectTitle}`}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
