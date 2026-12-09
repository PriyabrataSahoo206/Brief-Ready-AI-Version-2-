import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import type { UserProfile } from '../types/brief.ts';
import { getJwtSecret } from './config.ts';
import { getDb } from './db.ts';
import { OTP_RESEND_COOLDOWN_SECONDS, type OtpChannel } from './otp.ts';

export const SESSION_COOKIE_NAME = 'briefready_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const OTP_COOLDOWN_MS = OTP_RESEND_COOLDOWN_SECONDS * 1000; // 30 seconds per target+channel

export interface AuthenticatedRequest extends Request {
  authUser?: UserProfile;
}

interface JwtPayload {
  sub: string;
  email: string;
  iat?: number;
  exp?: number;
}

const otpCooldownMap = new Map<string, number>();

export function checkOtpCooldown(channel: OtpChannel, target: string): number {
  const key = `${channel}:${target.trim().toLowerCase()}`;
  const lastSent = otpCooldownMap.get(key);
  if (!lastSent) return 0;
  const elapsed = Date.now() - lastSent;
  if (elapsed >= OTP_COOLDOWN_MS) {
    otpCooldownMap.delete(key);
    return 0;
  }
  return Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
}

export function recordOtpSent(channel: OtpChannel, target: string): void {
  const key = `${channel}:${target.trim().toLowerCase()}`;
  otpCooldownMap.set(key, Date.now());
}

const OTP_ABUSE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_OTP_SENDS_PER_WINDOW = 8;
const otpAbuseIpMap = new Map<string, number[]>();
const otpAbuseTargetMap = new Map<string, number[]>();

export function checkOtpAbuseRateLimit(
  ip: string,
  target: string
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const checkBucket = (map: Map<string, number[]>, key: string) => {
    const recent = (map.get(key) ?? []).filter((ts) => now - ts < OTP_ABUSE_WINDOW_MS);
    if (recent.length >= MAX_OTP_SENDS_PER_WINDOW) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((OTP_ABUSE_WINDOW_MS - (now - oldest)) / 1000)
      );
      map.set(key, recent);
      return { allowed: false, retryAfterSeconds };
    }
    return { allowed: true, retryAfterSeconds: 0, recent };
  };

  const ipCheck = checkBucket(otpAbuseIpMap, ip || 'unknown');
  if (!ipCheck.allowed) return { allowed: false, retryAfterSeconds: ipCheck.retryAfterSeconds };

  const targetKey = target.trim().toLowerCase();
  const targetCheck = checkBucket(otpAbuseTargetMap, targetKey);
  if (!targetCheck.allowed) {
    return { allowed: false, retryAfterSeconds: targetCheck.retryAfterSeconds };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordOtpAbuseHit(ip: string, target: string): void {
  const now = Date.now();
  const pushHit = (map: Map<string, number[]>, key: string) => {
    const recent = (map.get(key) ?? []).filter((ts) => now - ts < OTP_ABUSE_WINDOW_MS);
    recent.push(now);
    map.set(key, recent);
  };
  pushHit(otpAbuseIpMap, ip || 'unknown');
  pushHit(otpAbuseTargetMap, target.trim().toLowerCase());
}

export function signSessionToken(user: UserProfile): string {
  return jwt.sign({ sub: user.id, email: user.email || user.mobileNumber || user.id }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: SESSION_TTL_SECONDS,
  });
}

export function setSessionCookie(res: Response, user: UserProfile): void {
  const token = signSessionToken(user);
  const cookieHeader = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ].join('; ');
  res.setHeader('Set-Cookie', cookieHeader);
}

export function clearSessionCookie(res: Response): void {
  const cookieHeader = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ].join('; ');
  res.setHeader('Set-Cookie', cookieHeader);
}

export function verifyCsrfForMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (req.get('X-Requested-With') === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.get('Origin');
  const expectedHost = req.get('X-Forwarded-Host') || req.get('Host');
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === expectedHost) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function resolveAuthenticatedUser(req: Request): UserProfile | null {
  const rawCookie = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawCookie || typeof rawCookie !== 'string') {
    return null;
  }

  try {
    const decoded = jwt.verify(rawCookie, getJwtSecret(), {
      algorithms: ['HS256'],
    }) as JwtPayload;
    if (!decoded.sub) return null;
    return getDb().findUserById(decoded.sub);
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!verifyCsrfForMutation(req)) {
    res.status(400).json({ error: 'Invalid request origin or missing CSRF header.' });
    return;
  }

  const rawCookie = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawCookie || typeof rawCookie !== 'string') {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const user = resolveAuthenticatedUser(req);
  if (!user) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.authUser = user;
  next();
}

const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_ANON_REQUESTS_PER_WINDOW = 30;
const anonRateWindowMap = new Map<string, number[]>();

export function checkAnalyzeRateLimit(ip: string): { allowed: boolean; retryAfterSeconds: number } {
  const key = ip || 'unknown';
  const now = Date.now();
  const recent = (anonRateWindowMap.get(key) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= MAX_ANON_REQUESTS_PER_WINDOW) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    anonRateWindowMap.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(now);
  anonRateWindowMap.set(key, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!verifyCsrfForMutation(req)) {
    res.status(400).json({ error: 'Invalid request origin or missing CSRF header.' });
    return;
  }

  const user = resolveAuthenticatedUser(req);
  if (user) {
    req.authUser = user;
  }
  next();
}

// ==================== FIREBASE AUTH ID TOKEN VERIFICATION ====================

interface CachedCerts {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let cachedFirebaseCerts: CachedCerts | null = null;
let cachedFirebaseProjectId: string | null = null;

function getFirebaseProjectId(): string {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) {
      cachedFirebaseProjectId = parsed.projectId;
      return parsed.projectId;
    }
  } catch {
    // ignore missing file
  }
  return process.env.FIREBASE_PROJECT_ID || 'clear-mile-ddrm3';
}

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedFirebaseCerts && now < cachedFirebaseCerts.expiresAtMs) {
    return cachedFirebaseCerts.certs;
  }

  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }

  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await resp.json()) as Record<string, string>;

  cachedFirebaseCerts = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseIdentity> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token.');
  }

  const decodedComplete = jwt.decode(idToken, { complete: true }) as {
    header?: { kid?: string; alg?: string };
  } | null;

  const kid = decodedComplete?.header?.kid;
  if (!kid || decodedComplete?.header?.alg !== 'RS256') {
    throw new Error('Invalid Firebase ID token header.');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const publicCert = certs[kid];
  if (!publicCert) {
    throw new Error('Firebase signing key was not found or rotated.');
  }

  const projectId = getFirebaseProjectId();
  const verified = jwt.verify(idToken, publicCert, {
    algorithms: ['RS256'],
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`,
  }) as {
    sub?: string;
    email?: string;
    name?: string;
    email_verified?: boolean;
  };

  if (!verified.sub || verified.sub.length > 128) {
    throw new Error('Invalid Firebase subject claim.');
  }

  const email = (verified.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Google account did not return an email address.');
  }

  return {
    uid: verified.sub,
    email,
    name: (verified.name || email.split('@')[0] || 'Freelancer').trim(),
    emailVerified: Boolean(verified.email_verified),
  };
}
