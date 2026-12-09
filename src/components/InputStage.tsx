import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Loader2,
  RefreshCw,
  Scissors,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { MAX_INPUT_CHARS, preprocessClientText } from '../utils/briefLogic';

interface InputStageProps {
  inputText: string;
  onInputChange: (val: string) => void;
  isAnalyzing: boolean;
  validationError: string | null;
  networkError: string | null;
  onAnalyze: () => void;
}

export function InputStage({
  inputText,
  onInputChange,
  isAnalyzing,
  validationError,
  networkError,
  onAnalyze,
}: InputStageProps) {
  const [showStrippedPreview, setShowStrippedPreview] = useState(false);

  const charCount = inputText.length;
  const isOverLimit = charCount > MAX_INPUT_CHARS;

  const preprocessPreview = useMemo(() => {
    if (!inputText.trim()) return null;
    return preprocessClientText(inputText);
  }, [inputText]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAnalyze();
  };

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-7 sm:py-9">
      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          Turn raw client messages into zero-assumption project briefs
        </h1>
        <p className="mt-2 text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed text-pretty">
          Paste an actual email thread, WhatsApp export, or Slack request below. Every extracted
          requirement is strictly tied to verbatim client evidence—nothing is guessed or silently
          filled in.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6"
        noValidate
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <label
            htmlFor="client-request-input"
            className="text-sm font-semibold text-slate-900 dark:text-white"
          >
            Client Project Request
          </label>
          <span
            className={`font-mono text-xs tabular-nums ${
              isOverLimit
                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                : charCount > MAX_INPUT_CHARS * 0.9
                ? 'text-amber-700 dark:text-amber-400 font-medium'
                : 'text-slate-500 dark:text-slate-400'
            }`}
            aria-live="polite"
          >
            {charCount.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()} characters
          </span>
        </div>

        <textarea
          id="client-request-input"
          value={inputText}
          onChange={(e) => onInputChange(e.target.value)}
          disabled={isAnalyzing}
          rows={9}
          maxLength={MAX_INPUT_CHARS + 500}
          placeholder="Paste the client's email thread, WhatsApp export, Slack message, or project chat verbatim here..."
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/60 px-4 py-3 text-sm sm:text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15 disabled:opacity-60 resize-y font-sans"
          aria-describedby="privacy-notice preprocessing-notice"
        />

        {/* Subtle Privacy Guardrail Notice */}
        <p
          id="privacy-notice"
          data-testid="privacy-guardrail-notice"
          className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
          <span>
            Requests are processed solely to generate your brief. Do not paste passwords, API keys,
            or confidential secrets.
          </span>
        </p>

        {/* Smart preprocessing notice */}
        <div
          id="preprocessing-notice"
          className="mt-3 flex flex-col gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <Scissors className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <strong className="font-medium text-slate-800 dark:text-slate-100">Smart preprocessing:</strong>{' '}
                Automatically strips irrelevant email signatures and legal disclaimers while
                preserving the client’s core message verbatim.
              </span>
            </div>
            {preprocessPreview?.hadFooterStripped && (
              <button
                type="button"
                onClick={() => setShowStrippedPreview((v) => !v)}
                className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white font-medium whitespace-nowrap shrink-0"
                aria-expanded={showStrippedPreview}
              >
                <span>
                  Footer detected ({preprocessPreview.strippedFooter.length} chars)
                </span>
                {showStrippedPreview ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {preprocessPreview?.hadFooterStripped && showStrippedPreview && (
            <div className="mt-1 pt-2 border-t border-slate-200 dark:border-slate-700">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Signature / legal footer excluded from analysis:
              </p>
              <pre className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                {preprocessPreview.strippedFooter}
              </pre>
            </div>
          )}
        </div>

        {/* Inline Validation Alert */}
        {validationError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-rose-900 dark:text-rose-100">Unable to audit this input</p>
              <p className="mt-0.5 text-rose-800 dark:text-rose-200">{validationError}</p>
            </div>
          </div>
        )}

        {/* Network / API Error with Retry */}
        {networkError && (
          <div
            role="alert"
            className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-rose-900 dark:text-rose-100">Analysis request failed</p>
                <p className="mt-0.5 text-rose-800 dark:text-rose-200">{networkError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onAnalyze}
              disabled={isAnalyzing}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-rose-700 text-white hover:bg-rose-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry Analysis
            </button>
          </div>
        )}

        {/* Primary CTA */}
        <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Paste any real client request to generate a zero-assumption brief immediately — saved
            automatically to your workspace.
          </p>
          <button
            type="submit"
            disabled={isAnalyzing || isOverLimit}
            aria-busy={isAnalyzing}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-slate-400 dark:disabled:bg-slate-700 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Generating Brief...
              </>
            ) : (
              <>
                Generate Brief
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </form>

      {/* Evidence Classification Guide (Zero fake examples; pure engine documentation) */}
      <section aria-label="Evidence classification standard" className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" aria-hidden="true" />
            <span>Confirmed</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Explicitly stated in the client’s message and linked to an exact verbatim substring quote.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-400">
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
            <span>Unclear</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Subjective or unquantified phrasing flagged with its scope risk note and marked{' '}
            <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200">[To be confirmed]</span>.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-400">
            <HelpCircle className="w-4 h-4 text-[#F43F5E] shrink-0" aria-hidden="true" />
            <span>Missing</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Critical decisions absent from the text—audited across audience, pages, assets, deadline,
            budget, hosting, and sign-off criteria.
          </p>
        </div>
      </section>
    </main>
  );
}
