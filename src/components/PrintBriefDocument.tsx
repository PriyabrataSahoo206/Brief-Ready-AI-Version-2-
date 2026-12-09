import type { BriefSessionState, ReadinessSummary } from '../types/brief';
import { BRIEF_SECTION_META } from '../utils/briefLogic';

interface PrintBriefDocumentProps {
  session: BriefSessionState;
  readiness: ReadinessSummary;
}

export function PrintBriefDocument({ session, readiness }: PrintBriefDocumentProps) {
  const openItems = session.auditItems.filter((i) => i.status !== 'CONFIRMED');

  return (
    <article className="print-only text-slate-900 max-w-none">
      <header className="pb-4 mb-6 border-b-2 border-slate-900">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {session.projectTitle}
          </h1>
          <span className="font-mono text-xs text-slate-600">
            Project Brief v{session.version}
          </span>
        </div>
        <p className="mt-2 text-xs text-slate-700">
          Completeness Score: <strong>{readiness.score}%</strong> ({readiness.confirmedCount}{' '}
          Confirmed · {readiness.unclearCount} Unclear · {readiness.missingCount} Missing)
          {typeof session.mlAnalysis?.ambiguityScore === 'number'
            ? ` · Ambiguity Score: ${session.mlAnalysis.ambiguityScore}/100 (${session.mlAnalysis.ambiguityLevel})`
            : ''}{' '}
          — {readiness.bannerMessage}
        </p>
      </header>

      <div className="space-y-5">
        {BRIEF_SECTION_META.map((meta) => {
          const sec = session.briefSections[meta.key];
          return (
            <section key={meta.key} className="print-break-inside-avoid">
              <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-300 pb-1 mb-2">
                {meta.number}. {sec.title}
              </h2>
              <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                {sec.content}
              </p>
            </section>
          );
        })}

        <section className="print-break-inside-avoid pt-2">
          <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-300 pb-1 mb-2">
            Deliverables Checklist
          </h2>
          <ul className="space-y-1.5 text-sm text-slate-800">
            {session.checklist.map((item) => (
              <li key={item.id} className="flex items-baseline gap-2">
                <span className="font-mono text-xs">{item.completed ? '[x]' : '[ ]'}</span>
                <span>
                  {item.label}
                  {item.isToBeConfirmed && !item.label.includes('[To be confirmed]')
                    ? ' [To be confirmed]'
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {openItems.length > 0 && (
          <section className="print-break-inside-avoid pt-2">
            <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-300 pb-1 mb-2">
              Open Decisions Requiring Confirmation
            </h2>
            <ul className="space-y-1 text-xs text-slate-800 list-disc pl-5">
              {openItems.map((item) => (
                <li key={item.id}>
                  <strong>{item.status}</strong> ({item.category}): {item.requirement}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="mt-8 pt-3 border-t border-slate-300 text-[10px] text-slate-500 flex justify-between">
        <span>Prepared with BriefReady (Zero-Assumption Project Brief Engine)</span>
        <span>All [To be confirmed] items must be verified prior to fixed-price sign-off.</span>
      </footer>
    </article>
  );
}
