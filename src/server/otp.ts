import crypto from 'crypto';

export type OtpChannel = 'email' | 'mobile' | 'whatsapp';

export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 30;

/**
 * Generates a cryptographically secure random 6-digit numeric OTP (100000..999999 inclusive).
 */
export function generateOtpCode(): string {
  return crypto.randomInt(100000, 1_000_000).toString();
}

/**
 * Normalizes an email address before OTP hashing, signing, or comparison.
 */
export function normalizeOtpEmail(email: unknown): string {
  return String(email ?? '').trim().toLowerCase();
}

/**
 * Normalizes a submitted OTP code (handles numbers, internal spaces, and trailing whitespace).
 */
export function normalizeOtpCode(code: unknown): string {
  return String(code ?? '').replace(/\s+/g, '').trim();
}

/**
 * Computes a deterministic SHA-256 hex hash bound to the delivery channel and normalized destination.
 */
export function hashOtpCode(channel: OtpChannel, normalizedTarget: string, code: string): string {
  const cleanTarget =
    channel === 'email'
      ? normalizeOtpEmail(normalizedTarget)
      : String(normalizedTarget ?? '').trim().toLowerCase();
  const cleanCode = normalizeOtpCode(code);
  const payload = `${channel}:${cleanTarget}:${cleanCode}`;
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Constant-time comparison of two hex-encoded SHA-256 digests.
 */
export function timingSafeEqualHex(hexA: string, hexB: string): boolean {
  if (hexA.length !== hexB.length || hexA.length === 0 || hexA.length % 2 !== 0) {
    return false;
  }
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Constant-time comparison of two UTF-8 strings (e.g., base64url HMAC signatures).
 */
function timingSafeEqualUtf8(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Computes a SHA-256 hex digest of an otpToken for replay/attempt tracking without storing the raw token.
 */
export function hashOtpTokenDigest(otpToken: string): string {
  return crypto.createHash('sha256').update(otpToken, 'utf8').digest('hex');
}

/**
 * Signs a stateless, restart-proof otpToken binding normalizedEmail + code + expiresAt via HMAC-SHA256.
 * Never embeds the raw OTP code in the token payload.
 */
export function signOtpToken(params: {
  email: string;
  code: string;
  expiresAt: number;
  secret: string;
}): string {
  const normalizedEmail = normalizeOtpEmail(params.email);
  const normalizedCode = normalizeOtpCode(params.code);
  const expiresAt = Math.trunc(params.expiresAt);
  const sig = crypto
    .createHmac('sha256', params.secret)
    .update(`${normalizedEmail}:${normalizedCode}:${expiresAt}`, 'utf8')
    .digest('base64url');
  return Buffer.from(JSON.stringify({ exp: expiresAt, sig }), 'utf8').toString('base64url');
}

export type OtpTokenVerificationResult =
  | { valid: true; expiresAt: number; tokenDigest: string }
  | { valid: false; reason: 'malformed' | 'expired' | 'invalid'; tokenDigest?: string };

/**
 * Verifies a signed stateless otpToken against a normalized email and submitted OTP code.
 */
export function verifyOtpToken(params: {
  email: string;
  code: unknown;
  otpToken: unknown;
  secret: string;
  nowMs?: number;
}): OtpTokenVerificationResult {
  if (typeof params.otpToken !== 'string' || !params.otpToken.trim()) {
    return { valid: false, reason: 'malformed' };
  }
  const rawToken = params.otpToken.trim();
  const tokenDigest = hashOtpTokenDigest(rawToken);
  const nowMs = params.nowMs ?? Date.now();

  let parsed: { exp?: unknown; sig?: unknown };
  try {
    const json = Buffer.from(rawToken, 'base64url').toString('utf8');
    parsed = JSON.parse(json) as { exp?: unknown; sig?: unknown };
  } catch {
    return { valid: false, reason: 'malformed', tokenDigest };
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.exp !== 'number' ||
    !Number.isFinite(parsed.exp) ||
    parsed.exp <= 0 ||
    typeof parsed.sig !== 'string' ||
    parsed.sig.length < 16
  ) {
    return { valid: false, reason: 'malformed', tokenDigest };
  }

  const expiresAt = Math.trunc(parsed.exp);
  if (nowMs > expiresAt) {
    return { valid: false, reason: 'expired', tokenDigest };
  }
  // Reject tokens with fabricated far-future expiry timestamps
  if (expiresAt > nowMs + OTP_TTL_MS + 60_000) {
    return { valid: false, reason: 'invalid', tokenDigest };
  }

  const normalizedEmail = normalizeOtpEmail(params.email);
  const normalizedCode = normalizeOtpCode(params.code);
  if (!normalizedEmail || !normalizedCode) {
    return { valid: false, reason: 'invalid', tokenDigest };
  }

  const expectedSig = crypto
    .createHmac('sha256', params.secret)
    .update(`${normalizedEmail}:${normalizedCode}:${expiresAt}`, 'utf8')
    .digest('base64url');

  if (!timingSafeEqualUtf8(parsed.sig, expectedSig)) {
    return { valid: false, reason: 'invalid', tokenDigest };
  }

  return { valid: true, expiresAt, tokenDigest };
}
