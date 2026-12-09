import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Plus,
  Quote,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  AUDIT_CATEGORIES,
  type AuditCategory,
  type AuditItem,
  type RequirementStatus,
} from '../types/brief';
import type { ActiveHighlight } from './SourceEvidencePane';

type StatusFilter = 'ALL' | RequirementStatus;

interface RequirementAuditTabProps {
  items: AuditItem[];
  activeHighlight: ActiveHighlight | null;
  lockedHighlightId: string | null;
  onHoverItem: (item: AuditItem | null) => void;
  onSelectItem: (item: AuditItem) => void;
  onChangeItemStatus: (id: string, nextStatus: RequirementStatus) => void;
  onUpdateItemText: (id: string, nextRequirement: string) => void;
  onAddManualItem: (payload: {
    status: RequirementStatus;
    category: AuditCategory;
    requirement: string;
  }) => void;
}

export function RequirementAuditTab({
  items,
  activeHighlight,
  lockedHighlightId,
  onHoverItem,
  onSelectItem,
  onChangeItemStatus,
  onUpdateItemText,
  onAddManualItem,
}: RequirementAuditTabProps) {
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [manualStatus, setManualStatus] = useState<RequirementStatus>('CONFIRMED');
  const [manualCategory, setManualCategory] = useState<AuditCategory>(AUDIT_CATEGORIES[0]);
  const [manualRequirement, setManualRequirement] = useState('');

  const counts = useMemo(() => {
    return {
      ALL: items.length,
      CONFIRMED: items.filter((i) => i.status === 'CONFIRMED').length,
      UNCLEAR: items.filter((i) => i.status === 'UNCLEAR').length,
      MISSING: items.filter((i) => i.status === 'MISSING').length,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    if (filter === 'ALL') return items;
    return items.filter((i) => i.status === filter);
  }, [items, filter]);

  const groupedByCategory = useMemo(() => {
    return AUDIT_CATEGORIES.map((category) => ({
      category,
      entries: filteredItems.filter((item) => item.category === category),
    })).filter((group) => group.entries.length > 0);
  }, [filteredItems]);

  const filterButtons: Array<{ key: StatusFilter; label: string; count: number }> = [
    { key: 'ALL', label: 'All', count: counts.ALL },
    { key: 'CONFIRMED', label: 'Confirmed', count: counts.CONFIRMED },
    { key: 'UNCLEAR', label: 'Unclear', count: counts.UNCLEAR },
    { key: 'MISSING', label: 'Missing', count: counts.MISSING },
  ];

  const handleSubmitManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualRequirement.trim();
    if (!trimmed) return;
    onAddManualItem({
      status: manualStatus,
      category: manualCategory,
      requirement: trimmed,
    });
    setManualRequirement('');
    setIsAddingItem(false);
  };

  return (
    <div className="space-y-4">
      {/* Segmented Status Filter Bar + Manual Add Trigger */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Filter requirements by evidence status"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            {filterButtons.map((btn) => {
              const isActive = filter === btn.key;
              return (
                <button
                  key={btn.key}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setFilter(btn.key)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    isActive
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {btn.label}{' '}
                  <span className="font-mono text-[11px] opacity-75">({btn.count})</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setIsAddingItem((v) => !v)}
            aria-expanded={isAddingItem}
            data-testid="toggle-add-audit-item"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-300 dark:hover:border-indigo-500 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/40 transition-colors whitespace-nowrap shrink-0"
          >
            {isAddingItem ? (
              <>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Cancel
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Item
              </>
            )}
          </button>
        </div>

        {/* Inline Manual Requirement Form */}
        {isAddingItem && (
          <form
            onSubmit={handleSubmitManualItem}
            data-testid="manual-audit-item-form"
            className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/30 dark:bg-indigo-950/30 p-3.5 space-y-3"
          >
            <div className="text-xs font-semibold text-indigo-950 dark:text-indigo-200">
              Add Manual Requirement
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Status</span>
                <select
                  value={manualStatus}
                  onChange={(e) => setManualStatus(e.target.value as RequirementStatus)}
                  aria-label="Manual requirement status"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
                >
                  <option value="CONFIRMED">Confirmed</option>
                  <option value="UNCLEAR">Unclear</option>
                  <option value="MISSING">Missing</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Category</span>
                <select
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value as AuditCategory)}
                  aria-label="Manual requirement category"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
                >
                  {AUDIT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Requirement / Note</span>
              <input
                type="text"
                value={manualRequirement}
                onChange={(e) => setManualRequirement(e.target.value)}
                placeholder="Enter a requirement, risk, or missing decision..."
                aria-label="Manual requirement description"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
              />
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsAddingItem(false);
                  setManualRequirement('');
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!manualRequirement.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Save Item
              </button>
            </div>
          </form>
        )}

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Hover or click quotes to highlight source wording. Edit text, reclassify status, or add
          requirements inline.
        </p>
      </div>

      {/* Empty Filter State */}
      {groupedByCategory.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-6 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No requirements match the selected status filter.
          </p>
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className="mt-3 text-xs font-semibold text-slate-900 dark:text-white underline underline-offset-2"
          >
            Show all {counts.ALL} audited items
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByCategory.map((group) => (
            <section key={group.category} aria-label={group.category}>
              <div className="flex items-center justify-between gap-2 pb-1.5 mb-2.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-200 tracking-wide">
                  {group.category}
                </h3>
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {group.entries.length} {group.entries.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="space-y-2.5">
                {group.entries.map((item) => {
                  const hasQuote = Boolean(item.verbatimQuote && item.status !== 'MISSING');
                  const isHighlighted = activeHighlight?.itemId === item.id;
                  const isLocked = lockedHighlightId === item.id;

                  const statusConfig =
                    item.status === 'CONFIRMED'
                      ? {
                          badge:
                            'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
                          icon: (
                            <CheckCircle2
                              className="w-3.5 h-3.5 text-[#10B981] shrink-0"
                              aria-hidden="true"
                            />
                          ),
                          label: 'Confirmed',
                          activeRing: 'border-emerald-400 dark:border-emerald-500 ring-2 ring-emerald-500/15',
                        }
                      : item.status === 'UNCLEAR'
                      ? {
                          badge:
                            'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
                          icon: (
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-[#F59E0B] shrink-0"
                              aria-hidden="true"
                            />
                          ),
                          label: 'Unclear',
                          activeRing: 'border-amber-400 dark:border-amber-500 ring-2 ring-amber-500/15',
                        }
                      : {
                          badge:
                            'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70',
                          icon: (
                            <HelpCircle
                              className="w-3.5 h-3.5 text-[#F43F5E] shrink-0"
                              aria-hidden="true"
                            />
                          ),
                          label: 'Missing',
                          activeRing: 'border-slate-300 dark:border-slate-600',
                        };

                  return (
                    <article
                      key={item.id}
                      onMouseEnter={() => hasQuote && onHoverItem(item)}
                      onMouseLeave={() => hasQuote && onHoverItem(null)}
                      className={`rounded-xl border bg-white dark:bg-slate-900 p-3.5 transition-all duration-150 ${
                        isHighlighted || isLocked
                          ? statusConfig.activeRing
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      {/* Top Row: Quiet Metadata + Promote/Demote Status Control */}
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
                          <span>{item.category}</span>
                          {item.quoteSource === 'reply' && item.status === 'CONFIRMED' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">From reply</span>
                            </>
                          )}
                          {item.detectedByGuardrail && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-400 font-medium">
                                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                                NLP Guardrail
                              </span>
                            </>
                          )}
                          {item.demotedUnverified && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                                Unverified demoted
                              </span>
                            </>
                          )}
                          {item.manuallyAdjusted && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-600 dark:text-slate-300 font-medium">Edited</span>
                            </>
                          )}
                        </div>

                        <label className="inline-flex items-center shrink-0">
                          <span className="sr-only">
                            Status label for {item.requirement}
                          </span>
                          <div
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-md border ${statusConfig.badge}`}
                          >
                            {statusConfig.icon}
                            <select
                              value={item.status}
                              onChange={(e) =>
                                onChangeItemStatus(
                                  item.id,
                                  e.target.value as RequirementStatus
                                )
                              }
                              aria-label={`Change status for "${item.requirement}"`}
                              className="bg-transparent text-xs font-semibold cursor-pointer focus:outline-none pr-0.5 dark:bg-slate-900"
                            >
                              <option value="CONFIRMED">Confirmed</option>
                              <option value="UNCLEAR">Unclear</option>
                              <option value="MISSING">Missing</option>
                            </select>
                          </div>
                        </label>
                      </div>

                      {/* Inline Editable Requirement Text (wraps cleanly without horizontal clipping) */}
                      <textarea
                        value={item.requirement}
                        onChange={(e) => onUpdateItemText(item.id, e.target.value)}
                        rows={Math.min(3, Math.max(1, Math.ceil(item.requirement.length / 44)))}
                        aria-label={`Edit requirement text (${item.category})`}
                        className="w-full resize-none rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-slate-900 dark:focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800 bg-transparent px-1.5 py-1 -mx-1.5 text-sm font-semibold text-slate-900 dark:text-white leading-snug focus:outline-none focus:ring-2 focus:ring-slate-900/10 dark:focus:ring-indigo-500/20 transition-colors"
                      />

                      {/* Verbatim Quote Citation (Confirmed / Unclear) */}
                      {hasQuote && item.verbatimQuote && (
                        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => onSelectItem(item)}
                            className="w-full text-left group flex items-start justify-between gap-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100/80 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-700 px-3 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <Quote
                                className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 mt-0.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="text-xs text-slate-700 dark:text-slate-300 italic leading-relaxed break-words">
                                “{item.verbatimQuote}”
                              </span>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white whitespace-nowrap shrink-0 mt-0.5">
                              <Search className="w-3 h-3" aria-hidden="true" />
                              {isLocked ? 'Pinned' : 'Locate'}
                            </span>
                          </button>
                        </div>
                      )}

                      {/* Flagged Vague Phrase + Scope Risk Note (Unclear) */}
                      {item.status === 'UNCLEAR' && (item.flaggedPhrase || item.riskNote) && (
                        <div className="mt-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                          {item.flaggedPhrase && (
                            <div>
                              <span className="font-semibold">Flagged vague phrase: </span>
                              <span className="font-mono bg-amber-100/90 dark:bg-amber-500/25 px-1.5 py-0.5 rounded text-amber-950 dark:text-amber-100">
                                “{item.flaggedPhrase}”
                              </span>
                            </div>
                          )}
                          {item.riskNote && (
                            <p className="text-amber-900 dark:text-amber-200/90 leading-relaxed">
                              <span className="font-semibold">Scope risk: </span>
                              {item.riskNote}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Missing Risk Note */}
                      {item.status === 'MISSING' && item.riskNote && (
                        <p className="mt-2.5 text-xs text-rose-800 dark:text-rose-200 bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60 rounded-lg px-3 py-2 leading-relaxed">
                          <span className="font-semibold">Why this matters: </span>
                          {item.riskNote}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
