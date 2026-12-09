import { useState } from 'react';
import { AlertTriangle, Check, Plus, Trash2 } from 'lucide-react';
import type { BriefSectionKey, BriefSections, ChecklistItem } from '../types/brief';
import { BRIEF_SECTION_META } from '../utils/briefLogic';

interface EditableBriefTabProps {
  briefSections: BriefSections;
  checklist: ChecklistItem[];
  onUpdateSection: (key: BriefSectionKey, content: string) => void;
  onToggleChecklist: (id: string) => void;
  onUpdateChecklistLabel: (id: string, label: string) => void;
  onAddChecklistItem: (label: string) => void;
  onDeleteChecklistItem: (id: string) => void;
}

export function EditableBriefTab({
  briefSections,
  checklist,
  onUpdateSection,
  onToggleChecklist,
  onUpdateChecklistLabel,
  onAddChecklistItem,
  onDeleteChecklistItem,
}: EditableBriefTabProps) {
  const [newDeliverable, setNewDeliverable] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDeliverable.trim();
    if (!trimmed) return;
    onAddChecklistItem(trimmed);
    setNewDeliverable('');
  };

  const completedCount = checklist.filter((c) => c.completed).length;

  return (
    <div className="space-y-8">
      {/* Structured Editable Brief Sections */}
      <section aria-label="Editable project brief sections" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Zero-Assumption Project Brief
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Populated strictly from Confirmed client evidence across 8 structured sections. Edit
              any field inline—your manual edits are preserved when applying a client reply.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {BRIEF_SECTION_META.map((meta) => {
            const section = briefSections[meta.key];
            const hasTbc = section.content.includes('[To be confirmed]');

            return (
              <div
                key={meta.key}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`brief-section-${meta.key}`}
                    className="font-display text-sm font-bold text-slate-900 dark:text-white"
                  >
                    <span className="font-mono text-xs text-slate-400 mr-2">{meta.number}.</span>
                    {section.title}
                  </label>

                  <div className="flex items-center gap-2 text-xs">
                    {section.editedByUser && (
                      <span className="text-slate-500 dark:text-slate-400 font-medium">
                        Edited manually
                      </span>
                    )}
                    {hasTbc && (
                      <span className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
                        Contains [To be confirmed]
                      </span>
                    )}
                  </div>
                </div>

                <textarea
                  id={`brief-section-${meta.key}`}
                  value={section.content}
                  onChange={(e) => onUpdateSection(meta.key, e.target.value)}
                  rows={Math.min(7, Math.max(3, Math.ceil(section.content.length / 82)))}
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900/10 dark:focus:ring-indigo-500/20 resize-y transition-colors ${
                    hasTbc
                      ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/25 dark:bg-amber-950/20 focus:border-slate-900 dark:focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/35 dark:bg-slate-800/50 focus:border-slate-900 dark:focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800'
                  }`}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Interactive Deliverables Checklist */}
      <section
        aria-label="Interactive deliverables checklist"
        className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Deliverables Checklist
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Confirmed deliverables plus flagged unresolved items. Check off, edit labels inline,
              add, or remove deliverables.
            </p>
          </div>
          <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {completedCount} / {checklist.length} checked
          </span>
        </div>

        {/* Checklist Items */}
        <ul className="space-y-2" data-testid="deliverables-checklist">
          {checklist.length === 0 ? (
            <li className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
              No checklist items yet. Add a deliverable below.
            </li>
          ) : (
            checklist.map((item) => (
              <li
                key={item.id}
                className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                  item.isToBeConfirmed
                    ? 'border-amber-200/90 dark:border-amber-800/60 bg-amber-50/30 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.completed}
                  aria-label={`Mark "${item.label}" as ${item.completed ? 'incomplete' : 'complete'}`}
                  onClick={() => onToggleChecklist(item.id)}
                  className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    item.completed
                      ? 'bg-[#10B981] border-[#10B981] text-white'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:border-slate-500'
                  }`}
                >
                  {item.completed && <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />}
                </button>

                <input
                  type="text"
                  value={item.label}
                  aria-label={`Edit deliverable label: ${item.label}`}
                  onChange={(e) => onUpdateChecklistLabel(item.id, e.target.value)}
                  className={`flex-1 min-w-0 bg-transparent text-sm focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400 rounded px-1.5 py-0.5 ${
                    item.completed
                      ? 'line-through text-slate-400 dark:text-slate-500'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                />

                {item.isToBeConfirmed && (
                  <span className="hidden sm:inline font-mono text-[11px] font-medium text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0">
                    [To be confirmed]
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onDeleteChecklistItem(item.id)}
                  aria-label={`Delete deliverable "${item.label}"`}
                  className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            ))
          )}
        </ul>

        {/* Add New Deliverable Form */}
        <form onSubmit={handleAdd} className="flex items-center gap-2 pt-1">
          <label htmlFor="new-deliverable-input" className="sr-only">
            Add new deliverable item
          </label>
          <input
            id="new-deliverable-input"
            type="text"
            value={newDeliverable}
            onChange={(e) => setNewDeliverable(e.target.value)}
            placeholder="Add a deliverable or acceptance milestone..."
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-slate-900 dark:focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
          />
          <button
            type="submit"
            disabled={!newDeliverable.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add Item
          </button>
        </form>
      </section>
    </div>
  );
}
