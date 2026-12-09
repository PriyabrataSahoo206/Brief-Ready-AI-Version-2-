import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Mail,
  MessageSquare,
  MessageSquarePlus,
} from 'lucide-react';
import type { ClientQuestion, MessageChannel, QuestionPriority } from '../types/brief';
import {
  BLOCKING_IMPACT_GROUPS,
  composeClientMessage,
  normalizeQuestionImpactLabel,
} from '../utils/briefLogic';
import { formatTrackedEmailSubject, getBriefTrackingCode } from '../utils/contactValidation';
import { buildMailtoHref } from '../utils/localBriefStore';

interface ClientQuestionsTabProps {
  briefId?: string;
  questions: ClientQuestion[];
  emailSubject: string;
  projectTitle: string;
  clientEmail: string;
  onToggleQuestion: (id: string) => void;
  onUpdateQuestionText: (id: string, text: string) => void;
  onUpdateQuestionPriority: (id: string, priority: QuestionPriority) => void;
  onMoveQuestion: (id: string, direction: 'up' | 'down') => void;
  onChangeEmailSubject: (subject: string) => void;
  onCopyMessage: (formattedMessage: string) => void;
  onCopyBriefMarkdown: () => void;
  onOpenPasteReplyTab: () => void;
}

export function ClientQuestionsTab({
  briefId,
  questions,
  emailSubject,
  projectTitle,
  clientEmail,
  onToggleQuestion,
  onUpdateQuestionText,
  onUpdateQuestionPriority,
  onMoveQuestion,
  onChangeEmailSubject,
  onCopyMessage,
  onCopyBriefMarkdown,
  onOpenPasteReplyTab,
}: ClientQuestionsTabProps) {
  const [formatMode, setFormatMode] = useState<MessageChannel>('email');
  const selectedCount = questions.filter((q) => q.selected).length;

  const resolvedBaseSubject =
    emailSubject.trim() || `Clarifying project details — ${projectTitle}`;

  const trackedSubject = useMemo(
    () => (briefId ? formatTrackedEmailSubject(resolvedBaseSubject, briefId) : resolvedBaseSubject),
    [resolvedBaseSubject, briefId]
  );

  const briefCode = briefId ? getBriefTrackingCode(briefId) : null;

  const formattedMessage = useMemo(
    () => composeClientMessage(questions, formatMode, trackedSubject, projectTitle),
    [questions, formatMode, trackedSubject, projectTitle]
  );

  const emailBodyForMailto = useMemo(() => {
    const raw = composeClientMessage(questions, 'email', trackedSubject, projectTitle);
    return raw.replace(/^Subject:[^\n]*\n\n?/, '');
  }, [questions, trackedSubject, projectTitle]);

  const mailtoHref = useMemo(
    () =>
      buildMailtoHref({
        toEmail: clientEmail,
        subject: trackedSubject,
        body: emailBodyForMailto,
      }),
    [clientEmail, trackedSubject, emailBodyForMailto]
  );

  const priorityStyle = (priority: QuestionPriority) => {
    if (priority === 'High') {
      return 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/70';
    }
    if (priority === 'Medium') {
      return 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70';
    }
    return 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';
  };

  const groupedQuestions = useMemo(() => {
    return BLOCKING_IMPACT_GROUPS.map((tier) => ({
      tier,
      entries: questions
        .map((q, globalIdx) => ({ q, globalIdx }))
        .filter(({ q }) => normalizeQuestionImpactLabel(q) === tier),
    })).filter((group) => group.entries.length > 0);
  }, [questions]);

  return (
    <div className="space-y-6">
      {/* Prioritized Questions List — Grouped by Blocking Impact */}
      <section aria-label="Prioritized clarification questions" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Prioritised Client Questions
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Grouped in strict blocking order (Scope → Timeline → Budget → Content). Edit wording
              inline, reorder, or uncheck questions before copying.
            </p>
          </div>
          <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {selectedCount} of {questions.length} selected
          </span>
        </div>

        {questions.length === 0 ? (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/30 p-5 text-sm text-emerald-900 dark:text-emerald-200">
            All key project decisions are currently confirmed—no open clarification questions remain.
          </div>
        ) : (
          <div className="space-y-5" data-testid="grouped-questions-list">
            {groupedQuestions.map((group) => (
              <div key={group.tier} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
                  <h4 className="font-display text-xs font-bold text-indigo-800 dark:text-indigo-300 tracking-wide">
                    {group.tier}
                  </h4>
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                    {group.entries.length}{' '}
                    {group.entries.length === 1 ? 'question' : 'questions'}
                  </span>
                </div>

                <ul className="space-y-2.5">
                  {group.entries.map(({ q, globalIdx }) => (
                    <li
                      key={q.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        q.selected
                          ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                          : 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/70 dark:bg-slate-800/40 opacity-65'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={q.selected}
                          aria-label={`Include question in message: ${q.question}`}
                          onClick={() => onToggleQuestion(q.id)}
                          className={`mt-1 w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                            q.selected
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:border-slate-500'
                          }`}
                        >
                          {q.selected && (
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">{q.category}</span>

                            <div className="flex items-center gap-1.5">
                              <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => onMoveQuestion(q.id, 'up')}
                                  disabled={globalIdx === 0}
                                  aria-label={`Move question up: ${q.question}`}
                                  title="Move question up"
                                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onMoveQuestion(q.id, 'down')}
                                  disabled={globalIdx === questions.length - 1}
                                  aria-label={`Move question down: ${q.question}`}
                                  title="Move question down"
                                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 border-l border-slate-200 dark:border-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>

                              <label className="inline-flex items-center gap-1.5 text-xs">
                                <span className="sr-only">Priority for question</span>
                                <select
                                  value={q.priority}
                                  onChange={(e) =>
                                    onUpdateQuestionPriority(
                                      q.id,
                                      e.target.value as QuestionPriority
                                    )
                                  }
                                  aria-label={`Priority for "${q.question}"`}
                                  className={`rounded-md border px-2 py-0.5 text-xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-600/15 ${priorityStyle(
                                    q.priority
                                  )}`}
                                >
                                  <option value="High">High</option>
                                  <option value="Medium">Medium</option>
                                  <option value="Low">Low</option>
                                </select>
                              </label>
                            </div>
                          </div>

                          <textarea
                            value={q.question}
                            onChange={(e) => onUpdateQuestionText(q.id, e.target.value)}
                            aria-label={`Edit question text (${q.category})`}
                            rows={2}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/50 px-3 py-2 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15 resize-y"
                          />

                          {q.reason && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                              Why ask: {q.reason}
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Ready-to-Send Client Message Composer (Pre-filled mailto: + One-Click Copy) */}
      <section
        aria-label="Ready-to-send client message composer"
        className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Ready-to-Send Client Message
          </h3>

          <div
            role="group"
            aria-label="Message format"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto"
          >
            <button
              type="button"
              aria-pressed={formatMode === 'email'}
              onClick={() => setFormatMode('email')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                formatMode === 'email'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Mail className="w-3.5 h-3.5" aria-hidden="true" />
              Email Format
            </button>
            <button
              type="button"
              aria-pressed={formatMode === 'chat'}
              onClick={() => setFormatMode('chat')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                formatMode === 'chat'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              Chat / Slack
            </button>
          </div>
        </div>

        {/* Editable Email Subject (when Email Format selected) */}
        {formatMode === 'email' && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="composer-email-subject"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Email Subject Line
              </label>
              {briefCode && (
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Reference <strong className="text-slate-700 dark:text-slate-200">[BriefReady #{briefCode}]</strong>
                </span>
              )}
            </div>
            <input
              id="composer-email-subject"
              type="text"
              value={emailSubject}
              onChange={(e) => onChangeEmailSubject(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-slate-900 dark:focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </div>
        )}

        {/* Live Formatted Preview + One-Click Copy & Pre-Filled mailto: */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {formatMode === 'email' ? 'Formatted Email Preview' : 'Formatted Chat Preview'}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onCopyMessage(formattedMessage)}
                disabled={selectedCount === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Copy Client Message
              </button>

              {selectedCount > 0 && (
                <a
                  href={mailtoHref}
                  data-testid="mailto-dispatch-link"
                  title={
                    clientEmail
                      ? `Open your email client addressed to ${clientEmail}`
                      : 'Open your email client with subject and questions pre-filled'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Open in Email
                </a>
              )}

              <button
                type="button"
                onClick={onCopyBriefMarkdown}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Copy Full Brief (Markdown)
              </button>
            </div>
          </div>

          <pre
            data-testid="composed-message-preview"
            className="p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words font-sans"
          >
            {formattedMessage}
          </pre>
        </div>

        {/* Next Step: Paste Client Reply -> v2 */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Received answers back from the client?</span>
          <button
            type="button"
            onClick={onOpenPasteReplyTab}
            className="inline-flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 underline underline-offset-2"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
            Paste Client Reply → Re-run &amp; Generate v2 Brief
          </button>
        </div>
      </section>
    </div>
  );
}
