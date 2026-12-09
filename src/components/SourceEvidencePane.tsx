import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, FileText, Scissors } from 'lucide-react';
import type {
  AuditItem,
  ClientReplyRecord,
  QuoteSource,
  RequirementStatus,
} from '../types/brief';
import {
  findQuoteRange,
  findVagueHighlightSpans,
  type VagueTextSpan,
} from '../utils/briefLogic';

export interface ActiveHighlight {
  itemId: string;
  quote: string;
  status: RequirementStatus;
  source: QuoteSource;
  scrollTrigger: number;
}

interface SourceEvidencePaneProps {
  cleanedOriginalText: string;
  strippedOriginalFooter: string;
  clientReplies: ClientReplyRecord[];
  auditItems: AuditItem[];
  activeHighlight: ActiveHighlight | null;
  onClearHighlight: () => void;
}

function HighlightedTextBlock({
  text,
  quote,
  status,
  vagueSpans,
  selectedVagueId,
  onSelectVagueSpan,
  shouldScroll,
  scrollTrigger,
}: {
  text: string;
  quote: string | null;
  status: RequirementStatus | null;
  vagueSpans: VagueTextSpan[];
  selectedVagueId: string | null;
  onSelectVagueSpan: (span: VagueTextSpan) => void;
  shouldScroll: boolean;
  scrollTrigger: number;
}) {
  const markRef = useRef<HTMLElement | null>(null);
  const range = quote ? findQuoteRange(text, quote) : null;

  useEffect(() => {
    if (shouldScroll && range && markRef.current) {
      markRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [shouldScroll, range?.start, range?.end, scrollTrigger]);

  // Active hover/click quote focus takes priority so the user sees exact card-to-source linkage
  if (range) {
    const before = text.slice(0, range.start);
    const match = text.slice(range.start, range.end);
    const after = text.slice(range.end);

    const markClass =
      status === 'UNCLEAR'
        ? 'bg-amber-200/95 dark:bg-amber-500/35 text-amber-950 dark:text-amber-100 rounded px-0.5 ring-2 ring-[#F59E0B]/55'
        : 'bg-emerald-200/95 dark:bg-emerald-500/35 text-emerald-950 dark:text-emerald-100 rounded px-0.5 ring-2 ring-[#10B981]/55';

    return (
      <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-200 font-sans">
        {before}
        <mark ref={markRef} data-testid="evidence-highlight-mark" className={markClass}>
          {match}
        </mark>
        {after}
      </div>
    );
  }

  // Improvement 1: Always highlight detected vague phrases directly inside the original text
  if (vagueSpans.length > 0) {
    const nodes: React.ReactNode[] = [];
    let cursor = 0;

    for (const span of vagueSpans) {
      if (span.start > cursor) {
        nodes.push(<span key={`txt-${cursor}`}>{text.slice(cursor, span.start)}</span>);
      }
      const isSelected = selectedVagueId === span.id;
      nodes.push(
        <button
          key={span.id}
          type="button"
          data-testid="inline-vague-highlight"
          title={span.riskNote}
          onClick={() => onSelectVagueSpan(span)}
          className={`inline text-left font-medium rounded px-0.5 border-b-2 border-dashed border-amber-500 transition-colors cursor-pointer ${
            isSelected
              ? 'bg-amber-200 dark:bg-amber-500/40 text-amber-950 dark:text-amber-100 ring-2 ring-amber-400/60'
              : 'bg-amber-100/80 dark:bg-amber-500/20 text-amber-950 dark:text-amber-200 hover:bg-amber-200/90 dark:hover:bg-amber-500/35'
          }`}
        >
          {text.slice(span.start, span.end)}
        </button>
      );
      cursor = span.end;
    }

    if (cursor < text.length) {
      nodes.push(<span key={`txt-${cursor}`}>{text.slice(cursor)}</span>);
    }

    return (
      <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-200 font-sans">
        {nodes}
      </div>
    );
  }

  return (
    <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-200 font-sans">
      {text}
    </div>
  );
}

export function SourceEvidencePane({
  cleanedOriginalText,
  strippedOriginalFooter,
  clientReplies,
  auditItems,
  activeHighlight,
  onClearHighlight,
}: SourceEvidencePaneProps) {
  const [showFooter, setShowFooter] = useState(false);
  const [selectedVagueId, setSelectedVagueId] = useState<string | null>(null);

  const originalVagueSpans = useMemo(
    () => findVagueHighlightSpans(cleanedOriginalText, auditItems),
    [cleanedOriginalText, auditItems]
  );

  const activeVagueSpan = useMemo(() => {
    if (originalVagueSpans.length === 0) return null;
    if (selectedVagueId) {
      return originalVagueSpans.find((s) => s.id === selectedVagueId) ?? originalVagueSpans[0];
    }
    return originalVagueSpans[0];
  }, [originalVagueSpans, selectedVagueId]);

  const isHighlightingOriginal =
    activeHighlight !== null &&
    (activeHighlight.source === 'original' ||
      (activeHighlight.source === 'reply' &&
        !clientReplies.some((r) => findQuoteRange(r.cleanedText, activeHighlight.quote))));

  return (
    <aside
      aria-label="Original Request Source"
      className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col xl:sticky xl:top-20 xl:max-h-[calc(100vh-6.5rem)]"
    >
      {/* Pane Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
            Original Request Source
          </h2>
        </div>

        {activeHighlight ? (
          <button
            type="button"
            onClick={onClearHighlight}
            className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 underline underline-offset-2 whitespace-nowrap shrink-0"
          >
            Clear highlight
          </button>
        ) : (
          <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
            Verbatim source
          </span>
        )}
      </div>

      {/* Scrollable Verbatim Content */}
      <div className="p-4 sm:p-5 overflow-y-auto pane-scroll space-y-4 flex-1">
        <div>
          {clientReplies.length > 0 && (
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
              Initial Client Message (v1)
            </div>
          )}
          <div className="rounded-lg bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 p-4">
            <HighlightedTextBlock
              text={cleanedOriginalText}
              quote={isHighlightingOriginal ? activeHighlight?.quote ?? null : null}
              status={isHighlightingOriginal ? activeHighlight?.status ?? null : null}
              vagueSpans={originalVagueSpans}
              selectedVagueId={activeVagueSpan?.id ?? null}
              onSelectVagueSpan={(span) => setSelectedVagueId(span.id)}
              shouldScroll={isHighlightingOriginal}
              scrollTrigger={activeHighlight?.scrollTrigger ?? 0}
            />
          </div>
        </div>

        {/* Improvement 1 — Inline Vague-Term Detector Callout */}
        {originalVagueSpans.length > 0 && (
          <div
            data-testid="vague-term-detector-panel"
            className="rounded-lg border border-amber-200/90 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/30 p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" aria-hidden="true" />
                Vague-Term Detector
              </span>
              <span className="font-mono text-[11px] text-amber-800 dark:text-amber-400 tabular-nums">
                {originalVagueSpans.length}{' '}
                {originalVagueSpans.length === 1 ? 'phrase' : 'phrases'} flagged
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {originalVagueSpans.map((span) => {
                const isSelected = activeVagueSpan?.id === span.id;
                return (
                  <button
                    key={span.id}
                    type="button"
                    onClick={() => setSelectedVagueId(span.id)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors ${
                      isSelected
                        ? 'bg-amber-200/90 dark:bg-amber-500/35 border-amber-400 dark:border-amber-500 text-amber-950 dark:text-amber-100 font-semibold'
                        : 'bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/50'
                    }`}
                  >
                    “{span.phrase}”
                  </button>
                );
              })}
            </div>

            {activeVagueSpan && (
              <p className="text-xs text-amber-950/90 dark:text-amber-200/90 leading-relaxed pt-1 border-t border-amber-200/70 dark:border-amber-800/60">
                <strong className="font-semibold">Why “{activeVagueSpan.phrase}” blocks scoping: </strong>
                {activeVagueSpan.riskNote}
              </p>
            )}
          </div>
        )}

        {/* Client Replies (v2, v3...) */}
        {clientReplies.map((reply) => {
          const matchesThisReply =
            activeHighlight !== null &&
            activeHighlight.source === 'reply' &&
            Boolean(findQuoteRange(reply.cleanedText, activeHighlight.quote));

          return (
            <div key={`reply-v${reply.version}`} className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                  Client Reply (v{reply.version})
                </span>
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">Verbatim</span>
              </div>
              <div className="rounded-lg bg-emerald-50/35 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/60 p-4">
                <HighlightedTextBlock
                  text={reply.cleanedText}
                  quote={matchesThisReply ? activeHighlight?.quote ?? null : null}
                  status={matchesThisReply ? activeHighlight?.status ?? null : null}
                  vagueSpans={[]}
                  selectedVagueId={null}
                  onSelectVagueSpan={() => {}}
                  shouldScroll={matchesThisReply}
                  scrollTrigger={activeHighlight?.scrollTrigger ?? 0}
                />
              </div>
            </div>
          );
        })}

        {/* Stripped Footer Disclosure */}
        {strippedOriginalFooter && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowFooter((v) => !v)}
              aria-expanded={showFooter}
              className="flex items-center justify-between w-full text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                Email signature / legal footer excluded ({strippedOriginalFooter.length} chars)
              </span>
              {showFooter ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
            {showFooter && (
              <pre className="mt-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-pre-wrap break-words">
                {strippedOriginalFooter}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Helper footer note */}
      <div className="px-4 sm:px-5 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
        Amber highlights mark vague phrases inline. Hover or click any audit card to locate its exact quote.
      </div>
    </aside>
  );
}
