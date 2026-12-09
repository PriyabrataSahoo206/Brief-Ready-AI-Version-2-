import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Loader2,
  Mail,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import type { SystemConfigStatus, UserProfile } from '../types/brief';
import { COUNTRY_CODES } from '../utils/contactValidation';
import { ConfigStatusPanel } from './ConfigStatusPanel';

interface AccountSettingsViewProps {
  user: UserProfile;
  configStatus: SystemConfigStatus | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onUserUpdated: (nextUser: UserProfile) => void;
  onShowToast: (msg: string) => void;
}

export function AccountSettingsView({
  user,
  configStatus,
  theme,
  onToggleTheme,
  onUserUpdated,
  onShowToast,
}: AccountSettingsViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Contact verification (Email or Mobile OTP)
  const [verifyChannel, setVerifyChannel] = useState<'email' | 'mobile'>('email');
  const [newEmail, setNewEmail] = useState(user.email || '');
  const [dialCode, setDialCode] = useState('+1');
  const [newMobile, setNewMobile] = useState(user.mobileNumber || '');
  const [pendingTarget, setPendingTarget] = useState<string | null>(null);
  const [pendingOtpToken, setPendingOtpToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [isVerifyingContact, setIsVerifyingContact] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const parseApiJson = async (resp: Response): Promise<Record<string, unknown> | null> => {
    const raw = await resp.text();
    if (!raw.trim()) return null;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  };

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (fullName.trim().length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }

    setIsSavingProfile(true);
    try {
      const resp = await fetch('/api/auth/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ fullName: fullName.trim() }),
      });
      const data = await parseApiJson(resp);
      if (!resp.ok || !data?.user) {
        const msg = typeof data?.error === 'string' ? data.error : '';
        setProfileError(msg || `Unable to update profile name (HTTP ${resp.status}).`);
        return;
      }
      onUserUpdated(data.user as UserProfile);
      onShowToast('Profile updated');
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setProfileError(`Network error while saving profile${detail}.`);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleStartContactVerify = async (e: FormEvent) => {
    e.preventDefault();
    setContactError(null);
    setIsVerifyingContact(true);
    try {
      const payload =
        verifyChannel === 'email'
          ? { channel: 'email', email: newEmail.trim().toLowerCase() }
          : { channel: 'mobile', mobileNumber: newMobile.trim(), countryDialCode: dialCode };

      const resp = await fetch('/api/auth/profile/contact/start', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });
      const data = await parseApiJson(resp);
      if (!resp.ok || !data) {
        const msg = typeof data?.error === 'string' ? data.error : '';
        setContactError(
          msg || `Unable to dispatch verification code (HTTP ${resp.status}). Please try again.`
        );
        return;
      }
      const targetStr = typeof data.target === 'string' ? data.target : '';
      const maskedStr =
        typeof data.maskedDestination === 'string' ? data.maskedDestination : targetStr;
      setPendingTarget(verifyChannel === 'email' ? targetStr.trim().toLowerCase() : targetStr);
      setPendingOtpToken(typeof data.otpToken === 'string' && data.otpToken ? data.otpToken : null);
      setOtpCode('');
      onShowToast(`6-digit OTP sent to ${maskedStr}`);
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setContactError(`Network error while sending OTP${detail}.`);
    } finally {
      setIsVerifyingContact(false);
    }
  };

  const handleCompleteContactVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingTarget) return;
    setContactError(null);
    setIsVerifyingContact(true);
    try {
      const resp = await fetch('/api/auth/profile/contact/verify', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          channel: verifyChannel,
          target: verifyChannel === 'email' ? pendingTarget.trim().toLowerCase() : pendingTarget,
          ...(verifyChannel === 'email' ? { email: pendingTarget.trim().toLowerCase() } : {}),
          code: otpCode.replace(/\D/g, '').slice(0, 6),
          ...(pendingOtpToken ? { otpToken: pendingOtpToken } : {}),
        }),
      });
      const data = await parseApiJson(resp);
      if (!resp.ok || !data?.user) {
        const msg = typeof data?.error === 'string' ? data.error : '';
        setContactError(msg || `Invalid or expired OTP code (HTTP ${resp.status}).`);
        return;
      }
      onUserUpdated(data.user as UserProfile);
      setPendingTarget(null);
      setPendingOtpToken(null);
      setOtpCode('');
      onShowToast(
        `${verifyChannel === 'email' ? 'Email address' : 'Mobile number'} verified and saved`
      );
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setContactError(`Network error while verifying OTP${detail}.`);
    } finally {
      setIsVerifyingContact(false);
    }
  };

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Account Settings &amp; Profile
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          Manage your freelancer identity, verified email or mobile OTP contact, appearance theme,
          and cloud synchronization.
        </p>
      </div>

      {/* Cloud Storage & Auth Status */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Cloud className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {user.authProvider === 'google'
                ? 'Cloud Firestore + Workspace Sync Active'
                : 'Authenticated Workspace Session Active'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {user.authProvider === 'google'
                ? 'Signed in with Google. Your project briefs and version snapshots sync with Cloud Firestore and the BriefReady server.'
                : 'Signed in via verified 6-digit OTP. Sign in with Google anytime if you also want cross-device Cloud Firestore sync.'}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Verified Account
        </span>
      </section>

      {/* Profile Display Name + Theme */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <form
          onSubmit={handleSaveName}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Profile Details
          </h2>
          <div>
            <label
              htmlFor="settings-fullname"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Display Name
            </label>
            <input
              id="settings-fullname"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none"
            />
          </div>

          {profileError && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {profileError}
            </p>
          )}

          <button
            type="submit"
            disabled={isSavingProfile}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors"
          >
            {isSavingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            Save Profile Name
          </button>
        </form>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Appearance Mode
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Switch between crisp daylight contrast and low-glare dark workspace mode across every
            pane.
          </p>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                Switch to Light Mode
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
                Switch to Dark Mode
              </>
            )}
          </button>
        </div>
      </div>

      {/* Verified Email & Mobile Contact Verification */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Verified Contact Methods
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Verify an additional email address or mobile number using a live 6-digit OTP.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-slate-700 dark:text-slate-300">
              <Mail className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              {user.email ? `${user.email} (${user.emailVerified ? 'Verified' : 'Unverified'})` : 'No email linked'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-slate-700 dark:text-slate-300">
              <Smartphone className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              {user.mobileNumber
                ? `${user.mobileNumber} (${user.mobileVerified ? 'Verified' : 'Unverified'})`
                : 'No mobile linked'}
            </span>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setVerifyChannel('email');
              setPendingTarget(null);
              setContactError(null);
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              verifyChannel === 'email'
                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Update / Verify Email
          </button>
          <button
            type="button"
            onClick={() => {
              setVerifyChannel('mobile');
              setPendingTarget(null);
              setContactError(null);
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              verifyChannel === 'mobile'
                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Update / Verify Mobile
          </button>
        </div>

        {contactError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{contactError}</span>
          </div>
        )}

        {!pendingTarget ? (
          <form onSubmit={handleStartContactVerify} className="flex flex-col sm:flex-row gap-2.5">
            {verifyChannel === 'email' ? (
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="name@company.com"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none"
              />
            ) : (
              <div className="flex-1 flex gap-2">
                <select
                  aria-label="Country dial code"
                  value={dialCode}
                  onChange={(e) => setDialCode(e.target.value)}
                  className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-2 text-xs text-slate-900 dark:text-white"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.dialCode}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  required
                  value={newMobile}
                  onChange={(e) => setNewMobile(e.target.value)}
                  placeholder="4155552671"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-600 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isVerifyingContact}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {isVerifyingContact && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              Send 6-Digit OTP
            </button>
          </form>
        ) : (
          <form onSubmit={handleCompleteContactVerify} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit OTP"
              className="sm:w-48 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-center font-mono text-base font-bold tracking-widest text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={isVerifyingContact || otpCode.length !== 6}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              Verify &amp; Link
            </button>
            <button
              type="button"
              onClick={() => setPendingTarget(null)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
          </form>
        )}
      </section>

      {/* Server Provider Configuration Status */}
      {configStatus && (
        <ConfigStatusPanel status={configStatus} onCopyUrl={(_, label) => onShowToast(label)} />
      )}
    </main>
  );
}
