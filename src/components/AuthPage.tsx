import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import type { SystemConfigStatus, UserProfile } from '../types/brief';
import { COUNTRY_CODES } from '../utils/contactValidation';
import { ConfigStatusPanel } from './ConfigStatusPanel';

type AuthMode = 'login' | 'signup' | 'recovery';
type AuthChannel = 'email' | 'mobile';
type AuthStep = 'form' | 'otp';

interface AuthPageProps {
  configStatus: SystemConfigStatus | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (user: UserProfile, meta?: { recoveredMessage?: string }) => void;
}

export function AuthPage({
  configStatus,
  theme,
  onToggleTheme,
  onAuthenticated,
}: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [channel, setChannel] = useState<AuthChannel>('email');
  const [step, setStep] = useState<AuthStep>('form');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [countryDialCode, setCountryDialCode] = useState('+1');
  const [mobileNumber, setMobileNumber] = useState('');

  const [otpCode, setOtpCode] = useState('');
  const [pendingTarget, setPendingTarget] = useState('');
  const [pendingMasked, setPendingMasked] = useState('');
  const [pendingChannel, setPendingChannel] = useState<AuthChannel>('email');
  const [pendingOtpToken, setPendingOtpToken] = useState<string | null>(null);

  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpExpirySeconds, setOtpExpirySeconds] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (otpExpirySeconds <= 0) return;
    const timer = window.setInterval(() => {
      setOtpExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpExpirySeconds]);

  const formattedExpiry = useMemo(() => {
    const mins = Math.floor(otpExpirySeconds / 60);
    const secs = otpExpirySeconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }, [otpExpirySeconds]);

  const resetToForm = (nextMode?: AuthMode) => {
    if (nextMode) setMode(nextMode);
    setStep('form');
    setOtpCode('');
    setPendingOtpToken(null);
    setErrorMsg(null);
    setInfoMsg(null);
    setOtpExpirySeconds(0);
  };

  const parseApiJson = async (resp: Response): Promise<{ data: Record<string, unknown> | null; rawText: string }> => {
    const rawText = await resp.text();
    if (!rawText.trim()) return { data: null, rawText: '' };
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      return { data: parsed && typeof parsed === 'object' ? parsed : null, rawText };
    } catch {
      return { data: null, rawText };
    }
  };

  const handleStartOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (mode === 'signup' && fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name (at least 2 characters).');
      return;
    }

    const endpoint =
      mode === 'signup'
        ? '/api/auth/signup/start'
        : mode === 'recovery'
        ? '/api/auth/recovery/start'
        : '/api/auth/login/start';

    const payload =
      channel === 'email'
        ? {
            channel: 'email',
            email: email.trim().toLowerCase(),
            ...(mode === 'signup' ? { fullName: fullName.trim() } : {}),
          }
        : {
            channel: 'mobile',
            mobileNumber: mobileNumber.trim(),
            countryDialCode,
            ...(mode === 'signup' ? { fullName: fullName.trim() } : {}),
          };

    setIsLoading(true);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });
      const { data } = await parseApiJson(resp);
      if (!resp.ok) {
        if (typeof data?.retryAfterSeconds === 'number') {
          setResendCooldown(data.retryAfterSeconds);
        }
        const serverError = typeof data?.error === 'string' ? data.error : '';
        setErrorMsg(
          serverError || `Unable to send verification code (HTTP ${resp.status}). Please try again.`
        );
        return;
      }
      if (!data) {
        setErrorMsg(
          'The server returned an unexpected non-JSON response while dispatching your OTP. Please wait a moment and try again.'
        );
        return;
      }

      const nextChannel = data.channel === 'mobile' ? 'mobile' : 'email';
      const targetStr =
        typeof data.target === 'string' && data.target
          ? data.target
          : channel === 'email'
          ? email.trim()
          : mobileNumber.trim();
      const maskedStr =
        typeof data.maskedDestination === 'string' && data.maskedDestination
          ? data.maskedDestination
          : targetStr;

      setPendingChannel(nextChannel);
      setPendingTarget(nextChannel === 'email' ? targetStr.trim().toLowerCase() : targetStr);
      setPendingMasked(maskedStr);
      setPendingOtpToken(typeof data.otpToken === 'string' && data.otpToken ? data.otpToken : null);
      setResendCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 30);
      setOtpExpirySeconds(typeof data.expiresInSeconds === 'number' ? data.expiresInSeconds : 300);
      setOtpCode('');
      setStep('otp');
      setInfoMsg(
        `6-digit verification code sent via ${
          nextChannel === 'mobile' ? 'SMS' : 'Email'
        } to ${maskedStr}.`
      );
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setErrorMsg(
        `Network error while requesting verification code${detail}. Please check your connection and try again.`
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanedCode = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanedCode.length !== 6) {
      setErrorMsg('Enter the complete 6-digit verification code.');
      return;
    }

    const endpoint =
      mode === 'signup'
        ? '/api/auth/signup/verify'
        : mode === 'recovery'
        ? '/api/auth/recovery/verify'
        : '/api/auth/login/verify';

    const normalizedTarget =
      pendingChannel === 'email' ? pendingTarget.trim().toLowerCase() : pendingTarget;
    const payload = {
      channel: pendingChannel,
      target: normalizedTarget,
      ...(pendingChannel === 'email'
        ? { email: normalizedTarget }
        : { mobileNumber: normalizedTarget }),
      ...(mode === 'signup' ? { fullName: fullName.trim() } : {}),
      code: cleanedCode,
      ...(pendingOtpToken ? { otpToken: pendingOtpToken } : {}),
    };

    setIsLoading(true);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });
      const { data } = await parseApiJson(resp);
      if (!resp.ok || !data?.user) {
        const serverError = typeof data?.error === 'string' ? data.error : '';
        setErrorMsg(
          serverError ||
            (resp.ok
              ? 'Unexpected response while verifying OTP. Please try again.'
              : `Invalid or expired verification code (HTTP ${resp.status}).`)
        );
        return;
      }

      const recoveredId =
        typeof data.recoveredIdentifier === 'string' ? data.recoveredIdentifier : pendingMasked;
      onAuthenticated(data.user as UserProfile, {
        recoveredMessage:
          mode === 'recovery' ? `Account access restored for ${recoveredId}.` : undefined,
      });
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setErrorMsg(`Network error while verifying OTP code${detail}. Please try again.`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setIsLoading(true);

    try {
      const resp = await fetch('/api/auth/otp/resend', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          channel: pendingChannel,
          target: pendingTarget,
        }),
      });
      const { data } = await parseApiJson(resp);
      if (!resp.ok) {
        if (typeof data?.retryAfterSeconds === 'number') {
          setResendCooldown(data.retryAfterSeconds);
        }
        const serverError = typeof data?.error === 'string' ? data.error : '';
        setErrorMsg(
          serverError || `Unable to resend OTP right now (HTTP ${resp.status}).`
        );
        return;
      }
      if (!data) {
        setErrorMsg('Server returned an unexpected response while resending OTP. Please try again.');
        return;
      }

      if (typeof data.otpToken === 'string' && data.otpToken) {
        setPendingOtpToken(data.otpToken);
      }
      setResendCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 30);
      setOtpExpirySeconds(typeof data.expiresInSeconds === 'number' ? data.expiresInSeconds : 300);
      setInfoMsg(`A fresh 6-digit OTP was sent to ${pendingMasked || pendingTarget}.`);
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setErrorMsg(`Network error while resending OTP${detail}.`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setIsGoogleLoading(true);
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      const idToken = await credential.user.getIdToken();
      const resp = await fetch('/api/auth/firebase-session', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ idToken }),
      });
      const { data } = await parseApiJson(resp);
      if (!resp.ok || !data?.user) {
        const serverError = typeof data?.error === 'string' ? data.error : '';
        setErrorMsg(serverError || 'Google sign-in could not be verified.');
        return;
      }
      onAuthenticated(data.user as UserProfile);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled.';
      if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Google sign-in popup was closed before completing authentication.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const modeHeading =
    mode === 'signup'
      ? 'Create your BriefReady account'
      : mode === 'recovery'
      ? 'Recover your account'
      : 'Sign in to BriefReady';

  const modeSubheading =
    mode === 'signup'
      ? 'Verify your email address or mobile number with a live 6-digit OTP.'
      : mode === 'recovery'
      ? 'Enter your registered email or mobile number to receive a recovery code.'
      : 'Passwordless 6-digit OTP or Google authentication for your freelancer workspace.';

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="w-full border-b border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F172A] dark:bg-emerald-500 text-white font-display font-bold text-sm">
              B
            </span>
            <div>
              <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-white">
                BriefReady
              </span>
              <span className="hidden sm:inline-block ml-2 text-xs text-slate-500 dark:text-slate-400">
                Zero-Assumption Scope Audit Platform
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                Light
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                Dark
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Centered Split Auth Layout */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Value Proposition Panel */}
          <div className="lg:col-span-5 space-y-6 pt-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                Zero-Assumption Guarantee
              </span>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                Stop quoting messy client messages on guesswork.
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                BriefReady audits emails, WhatsApp threads, and Slack messages using strict
                evidence verification—separating confirmed scope from ambiguities and missing
                project requirements before you commit.
              </p>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Verbatim Quote Traceability
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Every confirmed and unclear requirement links back to the exact client wording.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Smart Ambiguity &amp; 11-Point Missing Audit
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Flags vague words like &ldquo;modern&rdquo;, &ldquo;fast&rdquo;, or &ldquo;ASAP&rdquo; and surfaces missing budget, stack, or DoD gaps.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    [To be confirmed] Strict Brief Generation
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    8-section structured project briefs with live v1→v2 client reply diff tracking.
                  </p>
                </div>
              </div>
            </div>

            {configStatus && (
              <ConfigStatusPanel status={configStatus} compact={true} />
            )}
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm p-6 sm:p-8">
              {/* Mode Switcher */}
              {step === 'form' && (
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="grid grid-cols-3 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 mb-6"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    onClick={() => resetToForm('login')}
                    className={`rounded-md py-2 text-xs sm:text-sm font-semibold transition-colors ${
                      mode === 'login'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signup'}
                    onClick={() => resetToForm('signup')}
                    className={`rounded-md py-2 text-xs sm:text-sm font-semibold transition-colors ${
                      mode === 'signup'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'recovery'}
                    onClick={() => resetToForm('recovery')}
                    className={`rounded-md py-2 text-xs sm:text-sm font-semibold transition-colors ${
                      mode === 'recovery'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Recover
                  </button>
                </div>
              )}

              <div className="mb-5">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  {step === 'otp' ? 'Enter 6-digit verification code' : modeHeading}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  {step === 'otp'
                    ? `We sent a 6-digit OTP to ${pendingMasked || pendingTarget}. It expires in 5 minutes.`
                    : modeSubheading}
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-rose-800 dark:text-rose-200"
                >
                  <AlertCircle className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div
                  role="status"
                  className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {step === 'form' ? (
                <>
                  {/* Channel Toggle: Email or Mobile */}
                  <div className="mb-4">
                    <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Verification Method
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('email');
                          setErrorMsg(null);
                        }}
                        className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs sm:text-sm font-medium transition-colors ${
                          channel === 'email'
                            ? 'border-slate-900 dark:border-emerald-500 bg-slate-900 dark:bg-emerald-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Mail className="w-4 h-4" aria-hidden="true" />
                        Email Address
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('mobile');
                          setErrorMsg(null);
                        }}
                        className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs sm:text-sm font-medium transition-colors ${
                          channel === 'mobile'
                            ? 'border-slate-900 dark:border-emerald-500 bg-slate-900 dark:bg-emerald-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Smartphone className="w-4 h-4" aria-hidden="true" />
                        Mobile Number
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleStartOtp} className="space-y-4">
                    {mode === 'signup' && (
                      <div>
                        <label
                          htmlFor="auth-fullname"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Full Name
                        </label>
                        <input
                          id="auth-fullname"
                          type="text"
                          required
                          autoComplete="name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="e.g., Jordan Rivera"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-slate-900 dark:focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    )}

                    {channel === 'email' ? (
                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Email Address
                        </label>
                        <input
                          id="auth-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@studio.com"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-slate-900 dark:focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div>
                        <label
                          htmlFor="auth-mobile"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Mobile Number (SMS OTP)
                        </label>
                        <div className="flex gap-2">
                          <select
                            aria-label="Country dial code"
                            value={countryDialCode}
                            onChange={(e) => setCountryDialCode(e.target.value)}
                            className="w-36 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white focus:border-slate-900 dark:focus:border-emerald-500 focus:outline-none"
                          >
                            {COUNTRY_CODES.map((opt) => (
                              <option key={opt.code} value={opt.dialCode}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <input
                            id="auth-mobile"
                            type="tel"
                            required
                            autoComplete="tel"
                            value={mobileNumber}
                            onChange={(e) => setMobileNumber(e.target.value)}
                            placeholder="4155552671"
                            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-slate-900 dark:focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                        {configStatus && !configStatus.smsOtpReady && (
                          <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                            Twilio SMS credentials are not configured in Settings &gt; Secrets yet.
                            Use Email OTP or Google Sign-In, or add Twilio secrets first.
                          </p>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isLoading || isGoogleLoading}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] dark:bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          Sending 6-digit OTP...
                        </>
                      ) : mode === 'recovery' ? (
                        <>
                          <KeyRound className="w-4 h-4" aria-hidden="true" />
                          Send Recovery Code
                        </>
                      ) : mode === 'signup' ? (
                        <>
                          <UserCheck className="w-4 h-4" aria-hidden="true" />
                          Send Verification OTP
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                          Send Sign-In OTP
                        </>
                      )}
                    </button>
                  </form>

                  {/* Divider & Google Sign-In */}
                  <div className="my-5 flex items-center gap-3">
                    <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                      Or continue with
                    </span>
                    <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isLoading || isGoogleLoading}
                    className="w-full inline-flex items-center justify-center gap-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors"
                  >
                    {isGoogleLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        Signing in with Google...
                      </>
                    ) : (
                      <>
                        <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                          />
                        </svg>
                        Continue with Google
                      </>
                    )}
                  </button>

                  {mode === 'login' && (
                    <div className="mt-4 text-center">
                      <button
                        type="button"
                        onClick={() => resetToForm('recovery')}
                        className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline underline-offset-2"
                      >
                        Forgot your login or need account recovery?
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      Destination:{' '}
                      <strong className="font-mono text-slate-900 dark:text-white">
                        {pendingMasked || pendingTarget}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                      {otpExpirySeconds > 0 ? formattedExpiry : 'Expired'}
                    </span>
                  </div>

                  <div>
                    <label
                      htmlFor="auth-otp-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      6-Digit Verification Code
                    </label>
                    <input
                      id="auth-otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.45em] text-slate-900 dark:text-white placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:border-slate-900 dark:focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || otpCode.length !== 6}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] dark:bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        Verifying code...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Verify &amp; Continue
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => resetToForm()}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      Change {pendingChannel === 'mobile' ? 'number' : 'email'}
                    </button>

                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={resendCooldown > 0 || isLoading}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : 'Resend OTP'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
