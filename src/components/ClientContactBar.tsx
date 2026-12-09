import { useEffect, useState } from 'react';
import { Check, Hash, Mail, UserRound } from 'lucide-react';
import { getBriefTrackingCode, isValidEmail, normalizeEmail } from '../utils/contactValidation';

interface ClientContactBarProps {
  briefId?: string;
  clientName: string;
  clientEmail: string;
  isSaving: boolean;
  onSaveContact: (contact: { clientName: string; clientEmail: string }) => void;
}

export function ClientContactBar({
  briefId,
  clientName,
  clientEmail,
  isSaving,
  onSaveContact,
}: ClientContactBarProps) {
  const [name, setName] = useState(clientName);
  const [email, setEmail] = useState(clientEmail);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(clientName);
    setEmail(clientEmail);
  }, [clientName, clientEmail]);

  const isDirty =
    name.trim() !== clientName.trim() ||
    email.trim().toLowerCase() !== clientEmail.trim().toLowerCase();

  const trackingCode = briefId ? getBriefTrackingCode(briefId) : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedEmail = email.trim() ? normalizeEmail(email) : '';
    if (normalizedEmail && !isValidEmail(normalizedEmail)) {
      setError('Client email address is not a valid email format.');
      return;
    }

    onSaveContact({
      clientName: name.trim(),
      clientEmail: normalizedEmail,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Client email contact and thread linking"
      className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
          <UserRound className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          <span>Client Contact &amp; Email Reference</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          {trackingCode && (
            <span
              data-testid="brief-tracking-code"
              className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700 dark:text-slate-300"
            >
              <Hash className="w-3 h-3 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              {trackingCode}
            </span>
          )}
          {clientEmail ? (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
              <Mail className="w-3 h-3 text-[#10B981]" aria-hidden="true" />
              Ready for pre-filled mailto: email
            </span>
          ) : (
            <span>Add client email to pre-fill one-click mailto: clarification messages</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <div className="sm:col-span-4">
          <label
            htmlFor="brief-client-name"
            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
          >
            Client Name
          </label>
          <input
            id="brief-client-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Client full name"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/50 px-3 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-slate-900 dark:focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-5">
          <label
            htmlFor="brief-client-email"
            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
          >
            Client Email (Pre-Filled mailto: Dispatch)
          </label>
          <input
            id="brief-client-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="client@company.com"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/50 px-3 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-slate-900 dark:focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={!isDirty || isSaving}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            {isSaving ? 'Saving...' : 'Save Contact'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-rose-700 dark:text-rose-400 font-medium">
          {error}
        </p>
      )}
    </form>
  );
}
