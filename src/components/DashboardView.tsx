import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FilePlus2,
  FolderKanban,
  HelpCircle,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { BriefSummary, UserProfile } from '../types/brief';

interface DashboardViewProps {
  user: UserProfile;
  projects: BriefSummary[];
  isLoading: boolean;
  onCreateNewBrief: () => void;
  onOpenProject: (id: string) => void;
  onRenameProject: (id: string, nextTitle: string) => Promise<void> | void;
  onDownloadProject: (id: string) => Promise<void> | void;
  onDeleteProject: (id: string) => Promise<void> | void;
  onViewAllProjects: () => void;
}

export function DashboardView({
  user,
  projects,
  isLoading,
  onCreateNewBrief,
  onOpenProject,
  onRenameProject,
  onDownloadProject,
  onDeleteProject,
  onViewAllProjects,
}: DashboardViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const totalProjects = projects.length;
  const totalConfirmed = projects.reduce((sum, p) => sum + p.confirmedCount, 0);
  const totalUnclear = projects.reduce((sum, p) => sum + p.unclearCount, 0);
  const totalMissing = projects.reduce((sum, p) => sum + p.missingCount, 0);
  const avgCompleteness =
    totalProjects > 0
      ? Math.round(projects.reduce((sum, p) => sum + p.readinessScore, 0) / totalProjects)
      : 0;

  const recentProjects = projects.slice(0, 6);

  const commitRename = async (id: string) => {
    const clean = draftTitle.trim();
    if (clean) {
      await onRenameProject(id, clean);
    }
    setEditingId(null);
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Greeting & Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Zero-Assumption Freelancer Workspace
          </span>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome back, {user.fullName.split(' ')[0]}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Track confirmed deliverables, unresolved client ambiguities, and scope readiness across
            your projects.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNewBrief}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="w-4 h-4" aria-hidden="true" />
          Create New Brief
        </button>
      </div>

      {/* KPI Metrics Grid */}
      <section aria-label="Project overview metrics" className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Projects Analyzed</span>
            <FolderKanban className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {totalProjects}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Confirmed</span>
            <CheckCircle2 className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {totalConfirmed}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Unclear Phrases</span>
            <AlertTriangle className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {totalUnclear}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Missing Items</span>
            <HelpCircle className="w-4 h-4 text-[#F43F5E]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
            {totalMissing}
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Avg Completeness
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {avgCompleteness}%
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#10B981] rounded-full"
                style={{ width: `${avgCompleteness}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Recent Projects List */}
      <section
        aria-label="Recent project briefs"
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Recent Project Briefs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Reopen any project to review source evidence, edit the brief, or apply client replies.
            </p>
          </div>
          {totalProjects > 0 && (
            <button
              type="button"
              onClick={onViewAllProjects}
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              View all ({totalProjects})
            </button>
          )}
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Loading your project workspace...
          </div>
        ) : recentProjects.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <FolderKanban className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              No projects analyzed yet
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Paste your first client email, WhatsApp export, or Slack message to extract verified
              requirements and generate a zero-assumption brief.
            </p>
            <button
              type="button"
              onClick={onCreateNewBrief}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
            >
              <FilePlus2 className="w-4 h-4" aria-hidden="true" />
              Analyze First Client Request
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentProjects.map((proj) => {
              const isEditing = editingId === proj.id;
              const statusTone =
                proj.readinessScore < 40
                  ? 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/60'
                  : proj.readinessScore <= 75
                  ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60'
                  : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60';

              return (
                <div
                  key={proj.id}
                  className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename(proj.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          aria-label="Edit project title"
                          className="rounded-lg border border-indigo-400 bg-white dark:bg-slate-800 px-2.5 py-1 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void commitRename(proj.id)}
                          aria-label="Save project title"
                          className="p-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="Cancel rename"
                          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                          {proj.projectTitle}
                        </h3>
                        <span className="font-mono text-[11px] text-slate-400">v{proj.version}</span>
                        <span
                          className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border tabular-nums ${statusTone}`}
                        >
                          {proj.readinessScore}% Ready
                        </span>
                        {typeof proj.ambiguityScore === 'number' && (
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Ambiguity {proj.ambiguityScore}/100
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{proj.confirmedCount} Confirmed</span>
                      <span>·</span>
                      <span>{proj.unclearCount} Unclear</span>
                      <span>·</span>
                      <span>{proj.missingCount} Missing</span>
                      <span>·</span>
                      <span>Updated {new Date(proj.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors"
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
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDownloadProject(proj.id)}
                      title="Download Markdown brief"
                      aria-label={`Download Markdown for ${proj.projectTitle}`}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteProject(proj.id)}
                      title="Delete project"
                      aria-label={`Delete ${proj.projectTitle}`}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
