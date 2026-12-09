import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Mail,
  Server,
  Smartphone,
  XCircle,
} from 'lucide-react';
import type { SystemConfigStatus } from '../types/brief';

interface ConfigStatusPanelProps {
  status: SystemConfigStatus | null;
  compact?: boolean;
  onCopyUrl?: (url: string, label: string) => void;
}

export function ConfigStatusPanel({ status, compact = false, onCopyUrl }: ConfigStatusPanelProps) {
  const [expanded, setExpanded] = useState(!compact && Boolean(status && !status.allConfigured));

  if (!status) return null;

  const missingVars = status.variables.filter((v) => !v.configured);
  const configuredCount = status.variables.length - missingVars.length;

  const activeBannerTitle = status.gmailReady
    ? status.allConfigured
      ? 'Live Email & SMS OTP configuration active'
      : `Gmail SMTP ready — ${missingVars.length} optional/provider ${
          missingVars.length === 1 ? 'variable' : 'variables'
        } unset`
    : status.sendGridReady
    ? status.allConfigured
      ? 'Live SendGrid & SMS OTP configuration active'
      : `SendGrid Email ready — ${missingVars.length} server ${
          missingVars.length === 1 ? 'variable' : 'variables'
        } unset`
    : `OTP delivery incomplete — ${missingVars.length} ${
        missingVars.length === 1 ? 'variable' : 'variables'
      } unset`;

  return (
    <section
      aria-label="Server environment configuration status"
      data-testid="config-status-panel"
      className={`rounded-xl border overflow-hidden ${
        status.allConfigured
          ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/30'
          : 'border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/30'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {status.allConfigured ? (
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
              {activeBannerTitle}
            </span>
            <span className="ml-2 font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
              ({configuredCount}/{status.variables.length} set)
            </span>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-4 space-y-4">
          {!status.allConfigured && (
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              BriefReady sends live 6-digit verification OTPs via Gmail SMTP (
              <span className="font-mono text-slate-800 dark:text-slate-200">GMAIL_USER</span> +{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">GMAIL_APP_PASSWORD</span>
              ) or SendGrid for Email, and Twilio SMS (
              <span className="font-mono text-slate-800 dark:text-slate-200">TWILIO_ACCOUNT_SID</span>
              ,{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">TWILIO_AUTH_TOKEN</span>
              ,{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">TWILIO_FROM_NUMBER</span>
              ) for Mobile numbers—never mock OTPs. Set keys in{' '}
              <strong>Settings &gt; Secrets</strong>.
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {status.variables.map((item) => (
              <div
                key={item.key}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {item.key}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    {item.purpose}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                    item.configured
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {item.configured ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                      Set
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5 text-[#F43F5E]" aria-hidden="true" />
                      Missing
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {status.gmailReady ? (
                  <>
                    <Mail className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    Direct Gmail SMTP Transport Active
                  </>
                ) : status.sendGridReady ? (
                  <>
                    <Server className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    SendGrid Email Transport Active
                  </>
                ) : (
                  <>
                    <Server className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Email Transport Not Yet Configured
                  </>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                <Smartphone
                  className={`w-3.5 h-3.5 ${
                    status.smsOtpReady ? 'text-emerald-600' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                {status.smsOtpReady ? 'Twilio SMS OTP Active' : 'Twilio SMS OTP Unconfigured'}
              </span>
            </div>

            {!status.gmailReady && (
              <div className="flex items-start justify-between gap-3 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 px-3 py-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    SendGrid Inbound Parse (POST)
                  </div>
                  <code className="block font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all mt-0.5">
                    {status.sendGridInboundWebhookUrl}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (onCopyUrl) {
                      onCopyUrl(
                        status.sendGridInboundWebhookUrl,
                        'SendGrid Inbound Parse URL copied'
                      );
                    } else {
                      try {
                        await navigator.clipboard.writeText(status.sendGridInboundWebhookUrl);
                      } catch {
                        // ignore clipboard errors
                      }
                    }
                  }}
                  aria-label="Copy SendGrid Inbound Parse URL"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 shrink-0 transition-colors"
                >
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  Copy
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
