import 'dotenv/config';
import cookieParser from 'cookie-parser';
import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  type AuthenticatedRequest,
  checkAnalyzeRateLimit,
  checkOtpAbuseRateLimit,
  checkOtpCooldown,
  clearSessionCookie,
  recordOtpAbuseHit,
  recordOtpSent,
  requireAuth,
  resolveAuthenticatedUser,
  setSessionCookie,
  verifyCsrfForMutation,
  verifyFirebaseIdToken,
} from './src/server/auth.ts';
import {
  CommunicationError,
  sendEmailOtpMessage,
  sendLiveSendGridEmail,
  sendSmsOtpMessage,
} from './src/server/communications.ts';
import { getJwtSecret, getSystemConfigStatus, logStartupConfigStatus } from './src/server/config.ts';
import { type BriefRecord, type OtpVerificationResult, getDb } from './server/db.ts';
import {
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  generateOtpCode,
  hashOtpTokenDigest,
  normalizeOtpCode,
  normalizeOtpEmail,
  signOtpToken,
  verifyOtpToken,
} from './src/server/otp.ts';
import { sseBroker } from './src/server/sseBroker.ts';
import { registerWhatsAppCloudRoutes } from './server/services/whatsappCloudService.ts';
import type { BriefSessionState } from './src/types/brief.ts';
import {
  MAX_INPUT_CHARS,
  buildInitialSession,
  mergeReanalysisResult,
  preprocessClientText,
  validateClientInput,
} from './src/utils/briefLogic.ts';
import {
  extractBriefTrackingCode,
  getBriefTrackingCode,
  isValidE164,
  isValidEmail,
  isValidOtpCode,
  normalizeEmail,
  normalizePhoneToE164,
  parseEmailHeaderAddress,
} from './src/utils/contactValidation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, fields: 40 },
});

let briefEngineModulePromise: Promise<typeof import('./server/services/briefEngine.ts')> | null =
  null;

function getBriefEngine() {
  if (!briefEngineModulePromise) {
    briefEngineModulePromise = import('./server/services/briefEngine.ts');
  }
  return briefEngineModulePromise;
}

/**
 * Applies an inbound client reply to a brief using the AI Brief Re-Analyzer,
 * promoting [To be confirmed] items to Confirmed and incrementing vN -> vN+1 with audit trail.
 */
async function applyReplyToBrief(params: {
  brief: BriefRecord;
  rawBody: string;
  channel: 'email';
  senderAddress: string;
}): Promise<BriefRecord | null> {
  const db = getDb();
  const preprocessed = preprocessClientText(params.rawBody);
  const cleanedReply = preprocessed.cleanedText.trim();
  if (cleanedReply.length < 2) {
    return null;
  }

  const { reanalyzeWithClientReply } = await getBriefEngine();
  const reanalysis = await reanalyzeWithClientReply({
    cleanedOriginalText: params.brief.session.cleanedOriginalText,
    previousReplies: params.brief.session.clientReplies.map((r) => r.cleanedText),
    newReplyText: cleanedReply,
    currentAuditItems: params.brief.session.auditItems,
    currentBriefSections: params.brief.session.briefSections,
    prevSession: params.brief.session,
  });

  if (reanalysis.isValidReply === false) {
    return null;
  }

  const merged = mergeReanalysisResult(
    params.brief.session,
    params.rawBody,
    cleanedReply,
    preprocessed.strippedFooter,
    reanalysis
  );

  const updatedRecord = db.updateBriefForUser(params.brief.id, params.brief.userId, merged);
  if (updatedRecord) {
    const latestHistory = updatedRecord.session.versionHistory[0];
    db.recordBriefVersion({
      briefId: updatedRecord.id,
      userId: params.brief.userId,
      version: updatedRecord.session.version,
      replyText: cleanedReply,
      diff: latestHistory?.changes ?? [],
      session: updatedRecord.session,
    });
    sseBroker.emitToUser(params.brief.userId, 'brief:updated', {
      briefId: updatedRecord.id,
      session: updatedRecord.session,
      channel: params.channel,
      sender: params.senderAddress,
    });
  }
  return updatedRecord;
}

/**
 * Shared helper invoked by the SendGrid Inbound Parse webhook when an incoming
 * client email matches an active brief by Brief ID or client email address.
 */
async function processInboundReplyForBrief(params: {
  brief: BriefRecord;
  channel: 'email';
  senderAddress: string;
  recipientAddress: string;
  subject?: string;
  rawBody: string;
  providerMessageId: string;
}) {
  const db = getDb();

  // Guard against webhook retries / duplicate deliveries
  if (params.providerMessageId && db.hasMessageWithProviderId(params.providerMessageId)) {
    return;
  }

  const loggedMsg = db.logCommunicationMessage({
    briefId: params.brief.id,
    userId: params.brief.userId,
    direction: 'inbound',
    channel: params.channel,
    sender: params.senderAddress,
    recipient: params.recipientAddress,
    subject: params.subject ?? '',
    body: params.rawBody,
    status: 'Received',
    providerMessageId: params.providerMessageId,
  });

  sseBroker.emitToUser(params.brief.userId, 'message:received', {
    briefId: params.brief.id,
    message: loggedMsg,
  });

  try {
    await applyReplyToBrief({
      brief: params.brief,
      rawBody: params.rawBody,
      channel: params.channel,
      senderAddress: params.senderAddress,
    });
  } catch (err) {
    console.error('[BriefReady Webhook Re-Analyzer] Failed to auto-update brief:', err);
  }
}

function isAllowedCorsOrigin(origin: string, req: express.Request): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const reqHost = (req.get('X-Forwarded-Host') || req.get('Host') || '').split(',')[0].trim();
    if (reqHost && parsed.host === reqHost) {
      return true;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return true;
    }
    if (hostname.endsWith('.run.app')) {
      return true;
    }
    const configuredUrls = [process.env.APP_URL, process.env.PUBLIC_WEBHOOK_BASE_URL];
    for (const candidate of configuredUrls) {
      if (!candidate) continue;
      try {
        if (new URL(candidate).origin === parsed.origin) return true;
      } catch {
        // ignore invalid env URL
      }
    }
    return false;
  } catch {
    return false;
  }
}

function resolveServerBinding(): { host: string; port: number; isProd: boolean } {
  const isProd = process.env.NODE_ENV === 'production';
  const args = process.argv.slice(2);
  let cliPort: number | null = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) cliPort = parsed;
    }
    if (args[i].startsWith('--port=')) {
      const parsed = Number(args[i].slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0) cliPort = parsed;
    }
  }

  if (isProd) {
    const envPort = Number(process.env.PORT);
    return {
      host: '0.0.0.0',
      port: cliPort ?? (Number.isInteger(envPort) && envPort > 0 ? envPort : 3000),
      isProd: true,
    };
  }

  return {
    host: '0.0.0.0',
    port: cliPort ?? 3000,
    isProd: false,
  };
}

async function startServer() {
  const app = express();
  const { host: HOST, port: PORT, isProd } = resolveServerBinding();
  const db = getDb();

  app.set('trust proxy', 1);

  // Same-origin & preview CORS (reflects verified trusted origin with credentials, never wildcard '*')
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (origin && isAllowedCorsOrigin(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, Accept'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(cookieParser());
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  app.use(express.json({ limit: '256kb' }));

  logStartupConfigStatus();

  // ==================== SYSTEM HEALTH & CONFIG STATUS ====================

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get('/api/system/config-status', (_req, res) => {
    res.json(getSystemConfigStatus());
  });

  // ==================== LIVE EMAIL & MOBILE SMS OTP AUTH + GOOGLE SESSION ====================

  const safeApiStatus = (status: number): number => {
    if (status === 403 || status === 502 || status === 503 || status === 504) {
      return 424;
    }
    return status >= 400 && status < 600 ? status : 500;
  };

  const ensureAuthCsrf = (req: express.Request, res: express.Response): boolean => {
    if (!verifyCsrfForMutation(req)) {
      res.status(400).json({ error: 'Invalid request origin or missing CSRF header.' });
      return false;
    }
    return true;
  };

  const maskEmail = (email: string): string => email.replace(/(^.).*(@.*$)/, '$1***$2');
  const maskMobile = (phone: string): string =>
    phone.length <= 6 ? phone : `${phone.slice(0, 3)}••••${phone.slice(-3)}`;

  const resolveAuthChannelAndTarget = (
    body: Record<string, unknown> | undefined
  ):
    | { ok: true; channel: 'email' | 'mobile'; target: string; maskedDestination: string }
    | { ok: false; error: string } => {
    const rawChannel = typeof body?.channel === 'string' ? body.channel.trim().toLowerCase() : '';
    const rawEmail = typeof body?.email === 'string' ? body.email.trim() : '';
    const rawMobile =
      typeof body?.mobileNumber === 'string'
        ? body.mobileNumber.trim()
        : typeof body?.phone === 'string'
        ? body.phone.trim()
        : '';
    const rawIdentifier =
      typeof body?.identifier === 'string'
        ? body.identifier.trim()
        : typeof body?.target === 'string'
        ? body.target.trim()
        : '';
    const dialCode =
      typeof body?.countryDialCode === 'string' ? body.countryDialCode.trim() : undefined;

    const useMobile =
      rawChannel === 'mobile' ||
      rawChannel === 'sms' ||
      (!rawEmail && Boolean(rawMobile)) ||
      (!rawEmail && !rawMobile && Boolean(rawIdentifier) && !rawIdentifier.includes('@'));

    if (useMobile) {
      const candidate = rawMobile || rawIdentifier;
      const normalized = normalizePhoneToE164(candidate, dialCode);
      if (!normalized || !isValidE164(normalized)) {
        return {
          ok: false,
          error:
            'Please enter a valid mobile number in international format (e.g. +14155552671).',
        };
      }
      return {
        ok: true,
        channel: 'mobile',
        target: normalized,
        maskedDestination: maskMobile(normalized),
      };
    }

    const candidateEmail = normalizeOtpEmail(rawEmail || rawIdentifier);
    if (!candidateEmail || !isValidEmail(candidateEmail)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    const normalizedEmail = normalizeOtpEmail(normalizeEmail(candidateEmail));
    return {
      ok: true,
      channel: 'email',
      target: normalizedEmail,
      maskedDestination: maskEmail(normalizedEmail),
    };
  };

  // In-memory replay & failed-attempt guards for stateless HMAC otpTokens (pruned by expiry)
  const consumedOtpTokens = new Map<string, number>();
  const otpTokenFailedAttempts = new Map<string, { attempts: number; expiresAt: number }>();

  const pruneOtpTokenMaps = (nowMs: number) => {
    for (const [digest, exp] of consumedOtpTokens.entries()) {
      if (nowMs > exp) consumedOtpTokens.delete(digest);
    }
    for (const [digest, entry] of otpTokenFailedAttempts.entries()) {
      if (nowMs > entry.expiresAt) otpTokenFailedAttempts.delete(digest);
    }
  };

  const extractNormalizedSubmittedOtp = (body: Record<string, unknown> | undefined): string => {
    const rawCode = body?.code ?? body?.otp ?? body?.emailCode ?? body?.otpCode;
    return normalizeOtpCode(rawCode);
  };

  const dispatchOtpChallenge = async (
    channel: 'email' | 'mobile',
    target: string
  ): Promise<{ providerId: string; provider: string; otpToken: string; expiresAt: number }> => {
    const normalizedTarget =
      channel === 'email' ? normalizeOtpEmail(target) : String(target ?? '').trim();
    const code = generateOtpCode();
    if (channel === 'email') {
      const result = await sendEmailOtpMessage(normalizedTarget, code);
      const { expiresAtMs } = db.saveOtpChallenge({
        channel: 'email',
        target: normalizedTarget,
        code,
      });
      const otpToken = signOtpToken({
        email: normalizedTarget,
        code,
        expiresAt: expiresAtMs,
        secret: getJwtSecret(),
      });
      return {
        providerId: result.messageId,
        provider: result.provider,
        otpToken,
        expiresAt: expiresAtMs,
      };
    }
    const smsResult = await sendSmsOtpMessage(normalizedTarget, code);
    const { expiresAtMs } = db.saveOtpChallenge({
      channel: 'mobile',
      target: normalizedTarget,
      code,
    });
    const otpToken = signOtpToken({
      email: normalizedTarget,
      code,
      expiresAt: expiresAtMs,
      secret: getJwtSecret(),
    });
    return {
      providerId: smsResult.messageId,
      provider: smsResult.provider,
      otpToken,
      expiresAt: expiresAtMs,
    };
  };

  const verifyOtpChallengeStatelessFirst = (params: {
    channel: 'email' | 'mobile';
    target: string;
    code: string;
    otpToken?: unknown;
  }): OtpVerificationResult => {
    const normalizedTarget =
      params.channel === 'email'
        ? normalizeOtpEmail(params.target)
        : String(params.target ?? '').trim();
    const normalizedCode = normalizeOtpCode(params.code);
    const nowMs = Date.now();
    pruneOtpTokenMaps(nowMs);

    const rawToken = typeof params.otpToken === 'string' ? params.otpToken.trim() : '';
    if (rawToken) {
      const tokenDigest = hashOtpTokenDigest(rawToken);
      if (consumedOtpTokens.has(tokenDigest)) {
        return { approved: false, reason: 'not_found' };
      }
      const priorFailures = otpTokenFailedAttempts.get(tokenDigest);
      if (priorFailures && priorFailures.attempts >= OTP_MAX_ATTEMPTS) {
        consumedOtpTokens.set(tokenDigest, priorFailures.expiresAt);
        otpTokenFailedAttempts.delete(tokenDigest);
        return { approved: false, reason: 'max_attempts', remainingAttempts: 0 };
      }

      const tokenCheck = verifyOtpToken({
        email: normalizedTarget,
        code: normalizedCode,
        otpToken: rawToken,
        secret: getJwtSecret(),
        nowMs,
      });

      if (tokenCheck.valid) {
        consumedOtpTokens.set(tokenCheck.tokenDigest, tokenCheck.expiresAt);
        otpTokenFailedAttempts.delete(tokenCheck.tokenDigest);
        db.deleteOtpChallenge(params.channel, normalizedTarget);
        return { approved: true };
      }

      if (tokenCheck.reason === 'expired') {
        return { approved: false, reason: 'expired' };
      }

      // If a fresh DB challenge exists (e.g., resent from another tab), let DB decide;
      // otherwise track attempts against the stateless token itself.
      const dbFallback = db.verifyOtpChallenge({
        channel: params.channel,
        target: normalizedTarget,
        code: normalizedCode,
        consumeOnMatch: true,
        nowMs,
      });
      if (dbFallback.approved) {
        return dbFallback;
      }
      if (dbFallback.reason !== 'not_found') {
        return dbFallback;
      }

      const nextAttempts = (priorFailures?.attempts ?? 0) + 1;
      const expiryBound = nowMs + 5 * 60 * 1000;
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        consumedOtpTokens.set(tokenDigest, expiryBound);
        otpTokenFailedAttempts.delete(tokenDigest);
        return { approved: false, reason: 'max_attempts', remainingAttempts: 0 };
      }
      otpTokenFailedAttempts.set(tokenDigest, { attempts: nextAttempts, expiresAt: expiryBound });
      return {
        approved: false,
        reason: 'invalid',
        remainingAttempts: OTP_MAX_ATTEMPTS - nextAttempts,
      };
    }

    return db.verifyOtpChallenge({
      channel: params.channel,
      target: normalizedTarget,
      code: normalizedCode,
      consumeOnMatch: true,
      nowMs,
    });
  };

  const describeOtpFailure = (
    channelLabel: string,
    result: OtpVerificationResult
  ): { statusCode: number; message: string } => {
    if (result.reason === 'max_attempts') {
      return {
        statusCode: 429,
        message: `Maximum 5 verification attempts reached for ${channelLabel}. Request a new 6-digit OTP code to try again.`,
      };
    }
    if (result.reason === 'expired') {
      return {
        statusCode: 401,
        message: `Your ${channelLabel} verification code has expired (5-minute limit). Request a new OTP code.`,
      };
    }
    if (result.reason === 'not_found') {
      return {
        statusCode: 401,
        message: `No active ${channelLabel} verification code found. Request a new OTP code first.`,
      };
    }
    const rem = typeof result.remainingAttempts === 'number' ? result.remainingAttempts : 0;
    return {
      statusCode: 401,
      message: `Invalid ${channelLabel} verification code (${rem} ${
        rem === 1 ? 'attempt' : 'attempts'
      } remaining).`,
    };
  };

  app.post('/api/auth/signup/start', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const fullName = req.body?.fullName ?? req.body?.name;
      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
        return;
      }

      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }

      const existing =
        resolved.channel === 'email'
          ? db.findUserByEmail(resolved.target)
          : db.findUserByMobile(resolved.target);
      if (existing) {
        res.status(409).json({
          error:
            resolved.channel === 'email'
              ? 'An account with this email already exists. Please sign in instead.'
              : 'An account with this mobile number already exists. Please sign in instead.',
        });
        return;
      }

      const rate = checkOtpAbuseRateLimit(req.ip || 'unknown', resolved.target);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many OTP requests. Please try again in ${rate.retryAfterSeconds}s.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
        return;
      }

      const wait = checkOtpCooldown(resolved.channel, resolved.target);
      if (wait > 0) {
        res.status(429).json({
          error: `Please wait ${wait}s before requesting another verification code.`,
          retryAfterSeconds: wait,
        });
        return;
      }

      const outcome = await dispatchOtpChallenge(resolved.channel, resolved.target);
      recordOtpSent(resolved.channel, resolved.target);
      recordOtpAbuseHit(req.ip || 'unknown', resolved.target);

      res.json({
        ok: true,
        success: true,
        message: 'OTP sent',
        channel: resolved.channel,
        target: resolved.target,
        email: resolved.channel === 'email' ? resolved.target : undefined,
        mobileNumber: resolved.channel === 'mobile' ? resolved.target : undefined,
        maskedDestination: resolved.maskedDestination,
        provider: outcome.provider,
        otpToken: outcome.otpToken,
        expiresAt: outcome.expiresAt,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        expiresInSeconds: 300,
      });
    } catch (err) {
      if (err instanceof CommunicationError) {
        console.error('[BriefReady OTP Signup Error]', err.message);
        res.status(safeApiStatus(err.statusCode)).json({ error: err.message });
        return;
      }
      console.error('[BriefReady OTP Signup Error]', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send verification code.',
      });
    }
  });

  const handleOtpResend = async (req: express.Request, res: express.Response) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }

      const rate = checkOtpAbuseRateLimit(req.ip || 'unknown', resolved.target);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many OTP requests. Please wait ${rate.retryAfterSeconds}s before trying again.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
        return;
      }

      const wait = checkOtpCooldown(resolved.channel, resolved.target);
      if (wait > 0) {
        res.status(429).json({
          error: `Please wait ${wait}s before requesting a new OTP code.`,
          retryAfterSeconds: wait,
        });
        return;
      }

      const outcome = await dispatchOtpChallenge(resolved.channel, resolved.target);
      recordOtpSent(resolved.channel, resolved.target);
      recordOtpAbuseHit(req.ip || 'unknown', resolved.target);

      res.json({
        ok: true,
        success: true,
        channel: resolved.channel,
        target: resolved.target,
        maskedDestination: resolved.maskedDestination,
        provider: outcome.provider,
        otpToken: outcome.otpToken,
        expiresAt: outcome.expiresAt,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        expiresInSeconds: 300,
      });
    } catch (err) {
      if (err instanceof CommunicationError) {
        console.error('[BriefReady OTP Resend Error]', err.message);
        res.status(safeApiStatus(err.statusCode)).json({ error: err.message });
        return;
      }
      console.error('[BriefReady OTP Resend Error]', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to resend verification code.',
      });
    }
  };

  app.post('/api/auth/signup/resend', handleOtpResend);
  app.post('/api/auth/otp/resend', handleOtpResend);

  app.post('/api/auth/signup/verify', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const fullName = req.body?.fullName ?? req.body?.name;
      const otpCode = extractNormalizedSubmittedOtp(req.body);

      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }

      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }

      if (!/^\d{6}$/.test(otpCode)) {
        res.status(400).json({ error: 'Enter the 6-digit verification code.' });
        return;
      }

      const existing =
        resolved.channel === 'email'
          ? db.findUserByEmail(resolved.target)
          : db.findUserByMobile(resolved.target);
      if (existing) {
        res.status(409).json({ error: 'An account with this contact already exists.' });
        return;
      }

      const check = verifyOtpChallengeStatelessFirst({
        channel: resolved.channel,
        target: resolved.target,
        code: otpCode,
        otpToken: req.body?.otpToken,
      });
      if (!check.approved) {
        const fail = describeOtpFailure(
          resolved.channel === 'email' ? 'Email' : 'Mobile SMS',
          check
        );
        res.status(fail.statusCode).json({ error: fail.message });
        return;
      }

      const user = db.createVerifiedUser({
        fullName: fullName.trim(),
        email: resolved.channel === 'email' ? resolved.target : undefined,
        mobileNumber: resolved.channel === 'mobile' ? resolved.target : undefined,
        authProvider: 'otp',
        emailVerified: resolved.channel === 'email',
        mobileVerified: resolved.channel === 'mobile',
      });

      setSessionCookie(res, user);
      res.status(201).json({ user });
    } catch (err) {
      if (err instanceof CommunicationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Verification failed. Please retry.',
      });
    }
  });

  app.post('/api/auth/login/start', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }

      const user =
        resolved.channel === 'email'
          ? db.findUserByEmail(resolved.target)
          : db.findUserByMobile(resolved.target);
      if (!user) {
        res.status(404).json({
          error:
            resolved.channel === 'email'
              ? 'No verified BriefReady account matches that email address. Create an account first.'
              : 'No verified BriefReady account matches that mobile number. Create an account first.',
        });
        return;
      }

      const rate = checkOtpAbuseRateLimit(req.ip || 'unknown', resolved.target);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many OTP requests. Please wait ${rate.retryAfterSeconds}s before trying again.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
        return;
      }

      const wait = checkOtpCooldown(resolved.channel, resolved.target);
      if (wait > 0) {
        res.status(429).json({
          error: `Please wait ${wait}s before requesting another login code.`,
          retryAfterSeconds: wait,
        });
        return;
      }

      const outcome = await dispatchOtpChallenge(resolved.channel, resolved.target);
      recordOtpSent(resolved.channel, resolved.target);
      recordOtpAbuseHit(req.ip || 'unknown', resolved.target);

      res.json({
        ok: true,
        success: true,
        message: 'OTP sent',
        channel: resolved.channel,
        target: resolved.target,
        provider: outcome.provider,
        maskedDestination: resolved.maskedDestination,
        otpToken: outcome.otpToken,
        expiresAt: outcome.expiresAt,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        expiresInSeconds: 300,
      });
    } catch (err) {
      if (err instanceof CommunicationError) {
        console.error('[BriefReady OTP Login Error]', err.message);
        res.status(safeApiStatus(err.statusCode)).json({ error: err.message });
        return;
      }
      console.error('[BriefReady OTP Login Error]', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send login OTP.',
      });
    }
  });

  app.post('/api/auth/login/verify', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const otpCode = extractNormalizedSubmittedOtp(req.body);
      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }
      if (!/^\d{6}$/.test(otpCode)) {
        res.status(400).json({ error: 'Enter a valid 6-digit verification code.' });
        return;
      }

      const user =
        resolved.channel === 'email'
          ? db.findUserByEmail(resolved.target)
          : db.findUserByMobile(resolved.target);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const check = verifyOtpChallengeStatelessFirst({
        channel: resolved.channel,
        target: resolved.target,
        code: otpCode,
        otpToken: req.body?.otpToken,
      });
      if (!check.approved) {
        const fail = describeOtpFailure(
          resolved.channel === 'email' ? 'Email' : 'Mobile SMS',
          check
        );
        res.status(fail.statusCode).json({ error: fail.message });
        return;
      }

      setSessionCookie(res, user);
      res.json({ user });
    } catch (err) {
      if (err instanceof CommunicationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Login verification failed.',
      });
    }
  });

  // Forgot Account / Login Recovery via verified Email or Mobile OTP
  app.post('/api/auth/recovery/start', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }

      const user =
        resolved.channel === 'email'
          ? db.findUserByEmail(resolved.target)
          : db.findUserByMobile(resolved.target);
      if (!user) {
        res.status(404).json({
          error:
            resolved.channel === 'email'
              ? 'No BriefReady account was found for that email address.'
              : 'No BriefReady account was found for that mobile number.',
        });
        return;
      }

      const rate = checkOtpAbuseRateLimit(req.ip || 'unknown', resolved.target);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many recovery OTP requests. Please wait ${rate.retryAfterSeconds}s.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
        return;
      }

      const wait = checkOtpCooldown(resolved.channel, resolved.target);
      if (wait > 0) {
        res.status(429).json({
          error: `Please wait ${wait}s before requesting another recovery code.`,
          retryAfterSeconds: wait,
        });
        return;
      }

      const outcome = await dispatchOtpChallenge(resolved.channel, resolved.target);
      recordOtpSent(resolved.channel, resolved.target);
      recordOtpAbuseHit(req.ip || 'unknown', resolved.target);

      res.json({
        ok: true,
        success: true,
        channel: resolved.channel,
        target: resolved.target,
        maskedDestination: resolved.maskedDestination,
        provider: outcome.provider,
        otpToken: outcome.otpToken,
        expiresAt: outcome.expiresAt,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        expiresInSeconds: 300,
      });
    } catch (err) {
      if (err instanceof CommunicationError) {
        console.error('[BriefReady OTP Recovery Error]', err.message);
        res.status(safeApiStatus(err.statusCode)).json({ error: err.message });
        return;
      }
      console.error('[BriefReady OTP Recovery Error]', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to start account recovery.',
      });
    }
  });

  app.post('/api/auth/recovery/verify', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const otpCode = extractNormalizedSubmittedOtp(req.body);
      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }
      if (!/^\d{6}$/.test(otpCode)) {
        res.status(400).json({ error: 'Enter the 6-digit recovery verification code.' });
        return;
      }

      const user =
        resolved.channel === 'email'
          ? db.findUserByEmail(resolved.target)
          : db.findUserByMobile(resolved.target);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const check = verifyOtpChallengeStatelessFirst({
        channel: resolved.channel,
        target: resolved.target,
        code: otpCode,
        otpToken: req.body?.otpToken,
      });
      if (!check.approved) {
        const fail = describeOtpFailure(
          resolved.channel === 'email' ? 'Email' : 'Mobile SMS',
          check
        );
        res.status(fail.statusCode).json({ error: fail.message });
        return;
      }

      setSessionCookie(res, user);
      res.json({
        user,
        recoveredChannel: resolved.channel,
        recoveredIdentifier: user.email || user.mobileNumber || resolved.target,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Account recovery verification failed.',
      });
    }
  });

  // Direct Email OTP dispatch & stateless verification endpoints
  app.post('/api/auth/send-otp', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const normalizedEmail = normalizeOtpEmail(req.body?.email ?? req.body?.target);
      if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      const rate = checkOtpAbuseRateLimit(req.ip || 'unknown', normalizedEmail);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many OTP requests. Please wait ${rate.retryAfterSeconds}s before trying again.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
        return;
      }

      const wait = checkOtpCooldown('email', normalizedEmail);
      if (wait > 0) {
        res.status(429).json({
          error: `Please wait ${wait}s before requesting another verification code.`,
          retryAfterSeconds: wait,
        });
        return;
      }

      const outcome = await dispatchOtpChallenge('email', normalizedEmail);
      recordOtpSent('email', normalizedEmail);
      recordOtpAbuseHit(req.ip || 'unknown', normalizedEmail);

      res.json({
        ok: true,
        success: true,
        message: 'OTP sent',
        channel: 'email',
        email: normalizedEmail,
        target: normalizedEmail,
        maskedDestination: maskEmail(normalizedEmail),
        provider: outcome.provider,
        otpToken: outcome.otpToken,
        expiresAt: outcome.expiresAt,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        expiresInSeconds: 300,
      });
    } catch (err) {
      if (err instanceof CommunicationError) {
        console.error('[BriefReady Send OTP Error]', err.message);
        res.status(safeApiStatus(err.statusCode)).json({ error: err.message });
        return;
      }
      console.error('[BriefReady Send OTP Error]', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send verification code.',
      });
    }
  });

  app.post('/api/auth/verify-otp', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const normalizedEmail = normalizeOtpEmail(req.body?.email ?? req.body?.target);
      if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      const otpCode = extractNormalizedSubmittedOtp(req.body);
      if (!/^\d{6}$/.test(otpCode)) {
        res.status(400).json({ error: 'Enter a valid 6-digit verification code.' });
        return;
      }

      const check = verifyOtpChallengeStatelessFirst({
        channel: 'email',
        target: normalizedEmail,
        code: otpCode,
        otpToken: req.body?.otpToken,
      });
      if (!check.approved) {
        const fail = describeOtpFailure('Email', check);
        res.status(fail.statusCode).json({ error: fail.message });
        return;
      }

      const existingUser = db.findUserByEmail(normalizedEmail);
      if (existingUser) {
        setSessionCookie(res, existingUser);
      }

      res.json({
        ok: true,
        success: true,
        verified: true,
        email: normalizedEmail,
        ...(existingUser ? { user: existingUser } : {}),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Email OTP verification failed.',
      });
    }
  });

  // Firebase Google Sign-In token exchange -> Express HttpOnly session cookie
  app.post('/api/auth/firebase-session', async (req, res) => {
    try {
      if (!ensureAuthCsrf(req, res)) return;
      const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
      if (!idToken) {
        res.status(400).json({ error: 'Missing Firebase ID token.' });
        return;
      }

      const identity = await verifyFirebaseIdToken(idToken);
      const user = db.upsertGoogleUser({
        firebaseUid: identity.uid,
        fullName: identity.name,
        email: identity.email,
        emailVerified: identity.emailVerified,
      });

      setSessionCookie(res, user);
      res.json({ user });
    } catch (err) {
      res.status(401).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to verify Google authentication token.',
      });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!ensureAuthCsrf(req, res)) return;
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/session', (req, res) => {
    const user = resolveAuthenticatedUser(req);
    res.json({ authenticated: Boolean(user), user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const patch: { fullName?: string; themePreference?: 'light' | 'dark' } = {};
      if (typeof req.body?.fullName === 'string') {
        if (req.body.fullName.trim().length < 2) {
          res.status(400).json({ error: 'Full name must be at least 2 characters.' });
          return;
        }
        patch.fullName = req.body.fullName.trim();
      }
      if (req.body?.themePreference === 'light' || req.body?.themePreference === 'dark') {
        patch.themePreference = req.body.themePreference;
      }
      const updated = db.updateUserProfile(req.authUser!.id, patch);
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update profile.',
      });
    }
  });

  app.post('/api/auth/profile/contact/start', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }

      const conflicting =
        resolved.channel === 'email'
          ? db.findUserByEmail(resolved.target)
          : db.findUserByMobile(resolved.target);
      if (conflicting && conflicting.id !== req.authUser!.id) {
        res.status(409).json({
          error:
            resolved.channel === 'email'
              ? 'This email address is already linked to another BriefReady account.'
              : 'This mobile number is already linked to another BriefReady account.',
        });
        return;
      }

      const rate = checkOtpAbuseRateLimit(req.ip || 'unknown', resolved.target);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many OTP requests. Please wait ${rate.retryAfterSeconds}s.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
        return;
      }

      const wait = checkOtpCooldown(resolved.channel, resolved.target);
      if (wait > 0) {
        res.status(429).json({
          error: `Please wait ${wait}s before requesting another verification code.`,
          retryAfterSeconds: wait,
        });
        return;
      }

      const outcome = await dispatchOtpChallenge(resolved.channel, resolved.target);
      recordOtpSent(resolved.channel, resolved.target);
      recordOtpAbuseHit(req.ip || 'unknown', resolved.target);

      res.json({
        ok: true,
        success: true,
        channel: resolved.channel,
        target: resolved.target,
        maskedDestination: resolved.maskedDestination,
        provider: outcome.provider,
        otpToken: outcome.otpToken,
        expiresAt: outcome.expiresAt,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        expiresInSeconds: 300,
      });
    } catch (err) {
      if (err instanceof CommunicationError) {
        console.error('[BriefReady Contact OTP Error]', err.message);
        res.status(safeApiStatus(err.statusCode)).json({ error: err.message });
        return;
      }
      console.error('[BriefReady Contact OTP Error]', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send contact verification OTP.',
      });
    }
  });

  app.post('/api/auth/profile/contact/verify', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const otpCode = extractNormalizedSubmittedOtp(req.body);
      const resolved = resolveAuthChannelAndTarget(req.body);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error });
        return;
      }
      if (!/^\d{6}$/.test(otpCode)) {
        res.status(400).json({ error: 'Enter the 6-digit verification code.' });
        return;
      }

      const check = verifyOtpChallengeStatelessFirst({
        channel: resolved.channel,
        target: resolved.target,
        code: otpCode,
        otpToken: req.body?.otpToken,
      });
      if (!check.approved) {
        const fail = describeOtpFailure(
          resolved.channel === 'email' ? 'Email' : 'Mobile SMS',
          check
        );
        res.status(fail.statusCode).json({ error: fail.message });
        return;
      }

      const updated = db.updateUserProfile(
        req.authUser!.id,
        resolved.channel === 'email'
          ? { email: resolved.target, emailVerified: true }
          : { mobileNumber: resolved.target, mobileVerified: true }
      );
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      setSessionCookie(res, updated);
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update verified contact.',
      });
    }
  });

  // ==================== REAL-TIME SSE STREAM (AUTHENTICATED) ====================

  app.get('/api/events/stream', requireAuth, (req: AuthenticatedRequest, res) => {
    const unsubscribe = sseBroker.subscribe(req.authUser!.id, res);
    req.on('close', unsubscribe);
  });

  // ==================== BRIEF ANALYSIS & RE-ANALYSIS (PROTECTED ROUTES) ====================

  app.post('/api/analyze', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const rate = checkAnalyzeRateLimit(req.authUser!.id);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many analysis requests from this session. Please wait ${rate.retryAfterSeconds}s and retry.`,
        });
        return;
      }

      const rawInput =
        typeof req.body?.rawRequest === 'string'
          ? req.body.rawRequest
          : typeof req.body?.rawText === 'string'
          ? req.body.rawText
          : null;
      const { clientName, clientEmail } = req.body ?? {};

      if (rawInput === null) {
        res.status(400).json({ error: 'Request body must include a valid text string.' });
        return;
      }
      if (rawInput.length > MAX_INPUT_CHARS) {
        res.status(400).json({
          error: `Input exceeds the maximum limit of ${MAX_INPUT_CHARS.toLocaleString()} characters.`,
        });
        return;
      }

      const preprocessed = preprocessClientText(rawInput);
      const validation = validateClientInput(preprocessed.cleanedText);
      if (!validation.valid) {
        res.status(422).json({
          isValidProjectRequest: false,
          validationMessage: validation.error,
        });
        return;
      }

      const { analyzeClientRequest } = await getBriefEngine();
      const result = await analyzeClientRequest(preprocessed.cleanedText);
      if (result.isValidProjectRequest === false) {
        res.json({
          ...result,
          cleanedText: preprocessed.cleanedText,
          strippedFooter: preprocessed.strippedFooter,
        });
        return;
      }

      const session = buildInitialSession(
        rawInput,
        preprocessed.cleanedText,
        preprocessed.strippedFooter,
        result
      );
      if (typeof clientName === 'string' && clientName.trim()) {
        session.clientName = clientName.trim();
      }
      if (typeof clientEmail === 'string' && isValidEmail(clientEmail)) {
        session.clientEmail = normalizeEmail(clientEmail);
      }

      const created = db.createBrief(req.authUser!.id, session);
      res.json({
        ...result,
        cleanedText: preprocessed.cleanedText,
        strippedFooter: preprocessed.strippedFooter,
        briefId: created.id,
        session: created.session,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const message =
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred while analyzing the client request.';

      if (status === 403 || status === 400) {
        res.status(424).json({
          error:
            'Unable to reach the analysis model with the configured credentials. Verify GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Analysis rate limit reached. Please wait a few seconds and click Retry Analysis.',
        });
        return;
      }
      res.status(safeApiStatus(status)).json({ error: message });
    }
  });

  app.post('/api/reanalyze', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const rate = checkAnalyzeRateLimit(req.authUser!.id);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many re-analysis requests. Please wait ${rate.retryAfterSeconds}s and retry.`,
        });
        return;
      }

      const {
        briefId,
        cleanedOriginalText,
        previousReplies,
        rawReplyText,
        replyText,
        currentAuditItems,
        currentBriefSections,
        currentSession,
      } = req.body ?? {};

      const incomingReply =
        typeof rawReplyText === 'string'
          ? rawReplyText
          : typeof replyText === 'string'
          ? replyText
          : null;

      if (typeof cleanedOriginalText !== 'string' || incomingReply === null) {
        res.status(400).json({ error: 'Both original request and client reply text are required.' });
        return;
      }
      if (incomingReply.length > MAX_INPUT_CHARS) {
        res.status(400).json({
          error: `Client reply exceeds the ${MAX_INPUT_CHARS.toLocaleString()}-character limit.`,
        });
        return;
      }

      const preprocessedReply = preprocessClientText(incomingReply);
      const trimmedReply = preprocessedReply.cleanedText.trim();
      if (trimmedReply.length < 3) {
        res.status(422).json({
          isValidReply: false,
          validationMessage: 'Please paste a non-empty client reply to update the brief.',
        });
        return;
      }

      const safePrevReplies = Array.isArray(previousReplies)
        ? previousReplies.filter((r): r is string => typeof r === 'string').slice(-5)
        : [];
      const safeAuditItems = Array.isArray(currentAuditItems) ? currentAuditItems : [];

      const existingForReanalysis =
        req.authUser && typeof briefId === 'string' && briefId
          ? db.getBriefForUser(briefId, req.authUser.id)
          : null;

      const prevSessionForDiff: BriefSessionState | undefined =
        existingForReanalysis?.session ??
        (currentSession && typeof currentSession === 'object'
          ? (currentSession as BriefSessionState)
          : undefined);

      const { reanalyzeWithClientReply } = await getBriefEngine();
      const result = await reanalyzeWithClientReply({
        cleanedOriginalText,
        previousReplies: safePrevReplies,
        newReplyText: trimmedReply,
        currentAuditItems: safeAuditItems,
        currentBriefSections,
        prevSession: prevSessionForDiff,
      });

      let updatedSession: BriefSessionState | undefined;
      if (req.authUser && existingForReanalysis && result.isValidReply !== false) {
        const merged = mergeReanalysisResult(
          existingForReanalysis.session,
          incomingReply,
          trimmedReply,
          preprocessedReply.strippedFooter,
          result
        );
        const saved = db.updateBriefForUser(existingForReanalysis.id, req.authUser.id, merged);
        if (saved) {
          updatedSession = saved.session;
          const latestHistory = saved.session.versionHistory[0];
          db.recordBriefVersion({
            briefId: saved.id,
            userId: req.authUser.id,
            version: saved.session.version,
            replyText: trimmedReply,
            diff: latestHistory?.changes ?? [],
            session: saved.session,
          });
        }
      }

      res.json({
        ...result,
        cleanedReplyText: trimmedReply,
        strippedReplyFooter: preprocessedReply.strippedFooter,
        session: updatedSession,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const message =
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred while re-analyzing the client reply.';
      if (status === 403 || status === 400) {
        res.status(424).json({
          error:
            'Unable to reach the analysis model with the configured credentials. Verify GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Analysis rate limit reached. Please wait a few seconds and retry.',
        });
        return;
      }
      res.status(safeApiStatus(status)).json({ error: message });
    }
  });

  // ==================== USER-SCOPED BRIEFS CRUD (AUTHENTICATED) ====================

  app.get('/api/briefs', requireAuth, (req: AuthenticatedRequest, res) => {
    const briefs = db.listBriefSummariesForUser(req.authUser!.id);
    res.json({ briefs });
  });

  app.post('/api/briefs', requireAuth, (req: AuthenticatedRequest, res) => {
    const { session } = req.body ?? {};
    if (!session || typeof session !== 'object') {
      res.status(400).json({ error: 'Brief session payload is required.' });
      return;
    }
    const created = db.createBrief(req.authUser!.id, session as BriefSessionState);
    res.status(201).json({ briefId: created.id, brief: created.session });
  });

  app.get('/api/briefs/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const brief = db.getBriefForUser(req.params.id, req.authUser!.id);
    if (!brief) {
      res.status(404).json({ error: 'Brief not found.' });
      return;
    }
    const messages = db.listMessagesForBrief(brief.id, req.authUser!.id);
    res.json({ brief: brief.session, messages });
  });

  app.patch('/api/briefs/:id/rename', requireAuth, (req: AuthenticatedRequest, res) => {
    const rawTitle = typeof req.body?.projectTitle === 'string' ? req.body.projectTitle.trim() : '';
    if (!rawTitle) {
      res.status(400).json({ error: 'Project title cannot be empty.' });
      return;
    }
    const updated = db.renameBriefForUser(req.params.id, req.authUser!.id, rawTitle);
    if (!updated) {
      res.status(404).json({ error: 'Brief not found.' });
      return;
    }
    res.json({ brief: updated.session });
  });

  app.patch('/api/briefs/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const { session } = req.body ?? {};
    if (!session || typeof session !== 'object') {
      res.status(400).json({ error: 'Brief session payload is required.' });
      return;
    }

    const candidate = session as BriefSessionState;
    if (candidate.clientEmail && candidate.clientEmail.trim()) {
      if (!isValidEmail(candidate.clientEmail)) {
        res.status(400).json({ error: 'Client email address is invalid.' });
        return;
      }
      candidate.clientEmail = normalizeEmail(candidate.clientEmail);
    }

    const updated = db.updateBriefForUser(req.params.id, req.authUser!.id, candidate);
    if (!updated) {
      res.status(404).json({ error: 'Brief not found.' });
      return;
    }

    res.json({ brief: updated.session });
  });

  app.delete('/api/briefs/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const deleted = db.deleteBriefForUser(req.params.id, req.authUser!.id);
    if (!deleted) {
      res.status(404).json({ error: 'Brief not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/briefs/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const brief = db.getBriefForUser(req.params.id, req.authUser!.id);
    if (!brief) {
      res.status(404).json({ error: 'Brief not found.' });
      return;
    }
    const messages = db.listMessagesForBrief(brief.id, req.authUser!.id);
    res.json({ messages });
  });

  app.get('/api/briefs/:id/versions', requireAuth, (req: AuthenticatedRequest, res) => {
    const brief = db.getBriefForUser(req.params.id, req.authUser!.id);
    if (!brief) {
      res.status(404).json({ error: 'Brief not found.' });
      return;
    }
    const versions = db.listBriefVersions(brief.id, req.authUser!.id);
    res.json({ versions });
  });

  // Real-time v1 -> v2 incremental update & diff engine (manual reply or synced email/IMAP reply)
  app.post('/api/briefs/:id/update-v2', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const existing = db.getBriefForUser(req.params.id, userId);
      if (!existing) {
        res.status(404).json({ error: 'Brief not found.' });
        return;
      }

      const rawInput =
        typeof req.body?.replyText === 'string'
          ? req.body.replyText
          : typeof req.body?.rawReplyText === 'string'
          ? req.body.rawReplyText
          : '';

      if (!rawInput.trim()) {
        res.status(422).json({
          isValidReply: false,
          validationMessage: 'Please paste a real client reply before updating the brief.',
        });
        return;
      }

      if (rawInput.length > MAX_INPUT_CHARS) {
        res.status(400).json({
          error: `Client reply exceeds the ${MAX_INPUT_CHARS.toLocaleString()}-character limit.`,
        });
        return;
      }

      const preprocessed = preprocessClientText(rawInput);
      const cleanedReply = preprocessed.cleanedText.trim();
      if (cleanedReply.length < 3) {
        res.status(422).json({
          isValidReply: false,
          validationMessage: 'The pasted client reply is too short to extract updates.',
        });
        return;
      }

      const prevVersion = existing.session.version;
      const { reanalyzeWithClientReply } = await getBriefEngine();
      const reanalysis = await reanalyzeWithClientReply({
        cleanedOriginalText: existing.session.cleanedOriginalText,
        previousReplies: existing.session.clientReplies.map((r) => r.cleanedText),
        newReplyText: cleanedReply,
        currentAuditItems: existing.session.auditItems,
        currentBriefSections: existing.session.briefSections,
        prevSession: existing.session,
      });

      if (reanalysis.isValidReply === false) {
        res.status(422).json({
          isValidReply: false,
          validationMessage:
            reanalysis.validationMessage ||
            'The client reply could not be processed as relevant project clarification.',
        });
        return;
      }

      const merged = mergeReanalysisResult(
        existing.session,
        rawInput,
        cleanedReply,
        preprocessed.strippedFooter,
        reanalysis
      );

      const saved = db.updateBriefForUser(existing.id, userId, merged);
      if (!saved) {
        res.status(404).json({ error: 'Brief not found.' });
        return;
      }

      const latestHistory = saved.session.versionHistory[0];
      db.recordBriefVersion({
        briefId: saved.id,
        userId,
        version: saved.session.version,
        replyText: cleanedReply,
        diff: latestHistory?.changes ?? [],
        session: saved.session,
      });

      const versions = db.listBriefVersions(saved.id, userId);

      sseBroker.emitToUser(userId, 'brief:updated', {
        briefId: saved.id,
        session: saved.session,
        channel: req.body?.source === 'email' || req.body?.source === 'imap' ? 'email' : 'manual',
      });

      res.json({
        isValidReply: true,
        brief: saved.session,
        session: saved.session,
        previousVersion: prevVersion,
        version: saved.session.version,
        diff: reanalysis.structuredDiff,
        resolvedChanges: reanalysis.resolvedChanges,
        guardrails: reanalysis.guardrails,
        versions,
        cleanedReplyText: cleanedReply,
        strippedReplyFooter: preprocessed.strippedFooter,
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const message =
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred while updating the brief to v2.';
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Unable to reach the Gemini analysis model with the configured credentials. Verify GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Gemini API rate limit reached. Please wait a few seconds and retry.',
        });
        return;
      }
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  const syncBriefEmailReplies = async (
    req: AuthenticatedRequest,
    res: express.Response,
    targetBriefId: string
  ) => {
    try {
      const userId = req.authUser!.id;
      let brief = db.getBriefForUser(targetBriefId, userId);
      if (!brief) {
        res.status(404).json({ error: 'Brief not found.' });
        return;
      }

      const briefCode = getBriefTrackingCode(brief.id);
      const initialVersion = brief.session.version;
      let syncedCount = 0;
      let appliedReplyCount = 0;

      // 1. Pull any matching unconverted inbound emails from inboxMessages (matched by Brief ID or client email)
      const matchingInboxEmails = db.findUnconvertedInboxEmailsForBrief({
        userId,
        clientEmail: brief.session.clientEmail,
        briefCode,
      });

      for (const inboxItem of matchingInboxEmails) {
        if (!inboxItem.providerMessageId || !db.hasMessageWithProviderId(inboxItem.providerMessageId)) {
          const logged = db.logCommunicationMessage({
            briefId: brief.id,
            userId,
            direction: 'inbound',
            channel: 'email',
            sender: inboxItem.senderAddress,
            recipient: req.authUser!.email || req.authUser!.mobileNumber || 'freelancer',
            subject: inboxItem.subject,
            body: inboxItem.body,
            status: 'Received',
            providerMessageId: inboxItem.providerMessageId,
          });
          sseBroker.emitToUser(userId, 'message:received', { briefId: brief.id, message: logged });
          syncedCount += 1;
        }
        db.markInboxMessageConverted(inboxItem.id, userId, brief.id);
      }

      // 2. Check all inbound emails on this brief and apply any that haven't yet been merged into v1 -> v2
      const messagesDesc = db.listMessagesForBrief(brief.id, userId);
      const inboundEmailsAsc = messagesDesc
        .filter((m) => m.direction === 'inbound' && m.channel === 'email')
        .reverse();

      const appliedRawSet = new Set(
        brief.session.clientReplies.map((r) => r.rawText.trim())
      );
      const appliedCleanedSet = new Set(
        brief.session.clientReplies.map((r) => r.cleanedText.trim())
      );

      for (const inboundMsg of inboundEmailsAsc) {
        const rawTrimmed = inboundMsg.body.trim();
        const cleanedTrimmed = preprocessClientText(rawTrimmed).cleanedText.trim();
        if (
          cleanedTrimmed.length < 2 ||
          appliedRawSet.has(rawTrimmed) ||
          appliedCleanedSet.has(cleanedTrimmed)
        ) {
          continue;
        }

        const updated = await applyReplyToBrief({
          brief,
          rawBody: inboundMsg.body,
          channel: 'email',
          senderAddress: inboundMsg.sender,
        });
        if (updated) {
          brief = updated;
          appliedRawSet.add(rawTrimmed);
          appliedCleanedSet.add(cleanedTrimmed);
          appliedReplyCount += 1;
        }
      }

      const latestBrief = db.getBriefForUser(brief.id, userId) ?? brief;
      const latestMessages = db.listMessagesForBrief(brief.id, userId);

      res.json({
        brief: latestBrief.session,
        messages: latestMessages,
        syncedCount,
        appliedReplyCount,
        updatedToVersion:
          latestBrief.session.version > initialVersion ? latestBrief.session.version : null,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to sync email replies right now.',
      });
    }
  };

  app.post('/api/briefs/:id/sync-replies', requireAuth, async (req: AuthenticatedRequest, res) => {
    await syncBriefEmailReplies(req, res, req.params.id);
  });

  app.post('/api/messages/email/sync', requireAuth, async (req: AuthenticatedRequest, res) => {
    const briefId = typeof req.body?.briefId === 'string' ? req.body.briefId.trim() : '';
    if (!briefId) {
      res.status(400).json({ error: 'A saved briefId is required to sync email replies.' });
      return;
    }
    await syncBriefEmailReplies(req, res, briefId);
  });

  // ==================== LIVE OUTBOUND EMAIL DISPATCH (WHATSAPP/SMS PAUSED) ====================

  app.post('/api/messages/whatsapp/send', requireAuth, (_req, res) => {
    res.status(424).json({
      error: 'WhatsApp and SMS messaging are currently paused. Use Email dispatch instead.',
      paused: true,
    });
  });

  app.post('/api/messages/email/send', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { briefId, toEmail, subject, body } = req.body ?? {};
    if (typeof briefId !== 'string' || !briefId) {
      res.status(400).json({ error: 'A saved briefId is required to send emails.' });
      return;
    }
    if (typeof subject !== 'string' || !subject.trim()) {
      res.status(400).json({ error: 'Email subject line is required.' });
      return;
    }
    if (typeof body !== 'string' || !body.trim()) {
      res.status(400).json({ error: 'Email body cannot be empty.' });
      return;
    }

    const brief = db.getBriefForUser(briefId, req.authUser!.id);
    if (!brief) {
      res.status(404).json({ error: 'Brief not found.' });
      return;
    }

    const rawEmail = typeof toEmail === 'string' && toEmail.trim() ? toEmail : brief.session.clientEmail || '';
    const targetEmail = normalizeEmail(rawEmail);
    if (!isValidEmail(targetEmail)) {
      res.status(400).json({
        error: 'Attach a valid client email address before sending via SendGrid.',
      });
      return;
    }

    if (brief.session.clientEmail !== targetEmail) {
      db.updateBriefForUser(briefId, req.authUser!.id, {
        ...brief.session,
        clientEmail: targetEmail,
      });
    }

    try {
      const sent = await sendLiveSendGridEmail({
        briefId,
        toEmail: targetEmail,
        subject: subject.trim(),
        text: body.trim(),
        replyToEmail:
          req.authUser!.email ||
          process.env.GMAIL_USER ||
          process.env.SENDGRID_VERIFIED_SENDER ||
          '',
      });

      const logged = db.logCommunicationMessage({
        briefId,
        userId: req.authUser!.id,
        direction: 'outbound',
        channel: 'email',
        sender: sent.from,
        recipient: targetEmail,
        subject: sent.trackedSubject,
        body: body.trim(),
        status: 'Sent',
        providerMessageId: sent.messageId,
      });

      sseBroker.emitToUser(req.authUser!.id, 'message:sent', { briefId, message: logged });
      res.json({
        message: logged,
        briefCode: sent.briefCode,
        replyTo: sent.replyTo,
        provider: sent.provider,
      });
    } catch (err) {
      const commErr =
        err instanceof CommunicationError
          ? err
          : new CommunicationError(500, err instanceof Error ? err.message : 'Email delivery failed.');

      const failedLog = db.logCommunicationMessage({
        briefId,
        userId: req.authUser!.id,
        direction: 'outbound',
        channel: 'email',
        sender: process.env.GMAIL_USER || process.env.SENDGRID_VERIFIED_SENDER || 'unconfigured',
        recipient: targetEmail,
        subject: subject.trim(),
        body: body.trim(),
        status: 'Failed',
        errorMessage: commErr.message,
      });

      sseBroker.emitToUser(req.authUser!.id, 'message:sent', { briefId, message: failedLog });
      res.status(commErr.statusCode).json({ error: commErr.message, message: failedLog });
    }
  });

  // ==================== INCOMING REQUESTS INBOX (AUTHENTICATED) ====================

  app.get('/api/inbox', requireAuth, (req: AuthenticatedRequest, res) => {
    const items = db.listInboxMessagesForUser(req.authUser!.id);
    res.json({ items });
  });

  app.post('/api/inbox/:id/convert', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const inboxItem = db.getInboxMessageById(req.params.id, req.authUser!.id);
      if (!inboxItem) {
        res.status(404).json({ error: 'Inbox message not found.' });
        return;
      }

      const rawText = inboxItem.subject
        ? `Subject: ${inboxItem.subject}\n\n${inboxItem.body}`
        : inboxItem.body;

      const preprocessed = preprocessClientText(rawText);
      const validation = validateClientInput(preprocessed.cleanedText);
      if (!validation.valid) {
        res.status(422).json({ error: validation.error });
        return;
      }

      const { analyzeClientRequest } = await getBriefEngine();
      const result = await analyzeClientRequest(preprocessed.cleanedText);
      if (result.isValidProjectRequest === false) {
        res.status(422).json({
          error:
            result.validationMessage ||
            'This incoming message could not be audited as a project request.',
        });
        return;
      }

      const session = buildInitialSession(
        rawText,
        preprocessed.cleanedText,
        preprocessed.strippedFooter,
        result
      );
      session.clientName = inboxItem.senderName || '';
      if (inboxItem.channel === 'email' && isValidEmail(inboxItem.senderAddress)) {
        session.clientEmail = normalizeEmail(inboxItem.senderAddress);
      }

      const created = db.createBrief(req.authUser!.id, session);
      db.markInboxMessageConverted(inboxItem.id, req.authUser!.id, created.id);

      db.logCommunicationMessage({
        briefId: created.id,
        userId: req.authUser!.id,
        direction: 'inbound',
        channel: 'email',
        sender: inboxItem.senderAddress,
        recipient: req.authUser!.email || req.authUser!.mobileNumber || 'freelancer',
        subject: inboxItem.subject,
        body: inboxItem.body,
        status: 'Received',
        providerMessageId: inboxItem.providerMessageId,
      });

      res.status(201).json({ briefId: created.id, session: created.session });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to convert inbox request into a brief.',
      });
    }
  });

  app.delete('/api/inbox/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const ok = db.archiveInboxMessage(req.params.id, req.authUser!.id);
    if (!ok) {
      res.status(404).json({ error: 'Inbox item not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ==================== LIVE INBOUND WEBHOOKS (SENDGRID ACTIVE, TWILIO PAUSED) ====================

  app.post('/api/webhooks/twilio/whatsapp', (_req, res) => {
    res.status(424).json({
      error: 'Twilio WhatsApp webhook is currently paused.',
      paused: true,
    });
  });

  app.post('/api/webhooks/twilio/status', (_req, res) => {
    res.status(424).json({
      error: 'Twilio status callback webhook is currently paused.',
      paused: true,
    });
  });

  app.post(
    '/api/webhooks/sendgrid/inbound',
    upload.none(),
    async (req, res) => {
      // Optional shared secret token verification if SENDGRID_WEBHOOK_TOKEN is set
      const configuredToken = process.env.SENDGRID_WEBHOOK_TOKEN?.trim();
      if (configuredToken) {
        const providedToken =
          (typeof req.query?.token === 'string' ? req.query.token : '') ||
          req.get('X-Webhook-Token') ||
          '';
        if (providedToken !== configuredToken) {
          res.status(403).json({ error: 'Invalid SendGrid inbound webhook token.' });
          return;
        }
      }

      const rawFrom = typeof req.body?.from === 'string' ? req.body.from : '';
      const rawTo = typeof req.body?.to === 'string' ? req.body.to : '';
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
      const textBody =
        typeof req.body?.text === 'string' && req.body.text.trim()
          ? req.body.text.trim()
          : typeof req.body?.html === 'string'
          ? req.body.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          : '';

      const { email: senderEmail, displayName } = parseEmailHeaderAddress(rawFrom);
      if (!senderEmail || !isValidEmail(senderEmail) || !textBody) {
        res.status(200).json({ ok: true, ignored: true });
        return;
      }

      const headersRaw = typeof req.body?.headers === 'string' ? req.body.headers : '';
      const msgIdMatch = /Message-ID:\s*<([^>]+)>/i.exec(headersRaw);
      const providerMessageId = msgIdMatch ? msgIdMatch[1].trim() : `sg-in-${Date.now()}`;

      // 1. Match by structured [BriefReady #BR-XXXXXXXX] token in subject, To/Reply-To, headers, or body
      const trackingCode = extractBriefTrackingCode(subject, rawTo, headersRaw, textBody);
      const matchedBrief =
        (trackingCode ? db.findBriefByTrackingCode(trackingCode) : null) ??
        db.findActiveBriefByClientEmail(senderEmail);

      if (matchedBrief) {
        res.status(200).json({
          ok: true,
          matchedBriefId: matchedBrief.id,
          matchedBy: trackingCode ? 'brief_id' : 'client_email',
        });
        void processInboundReplyForBrief({
          brief: matchedBrief,
          channel: 'email',
          senderAddress: senderEmail,
          recipientAddress: rawTo,
          subject,
          rawBody: textBody,
          providerMessageId,
        });
        return;
      }

      if (!db.hasInboxWithProviderId(providerMessageId)) {
        const inboxItem = db.createInboxMessage({
          channel: 'email',
          senderAddress: senderEmail,
          senderName: displayName,
          subject,
          body: textBody,
          providerMessageId,
        });
        sseBroker.emitToAllUsers('inbox:new', { item: inboxItem });
      }

      res.status(200).json({ ok: true, queuedToInbox: true });
    }
  );

  // ==================== ISOLATED META WHATSAPP CLOUD API (v25.0) ====================
  registerWhatsAppCloudRoutes(app, {
    db,
    getBriefEngine,
    sseBroker,
    requireAuth,
  });

  // Strict JSON-only catch-all for any unmatched /api or /api/* route (never falls through to HTML)
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: 'Not found: ' + req.originalUrl });
  });
  app.all('/api', (req, res) => {
    res.status(404).json({ error: 'Not found: ' + req.originalUrl });
  });

  // Mount Vite in middleware mode in dev, or serve prebuilt dist/ in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        res.status(404).json({ error: 'Not found: ' + req.originalUrl });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Global Express JSON error-handling middleware (prevents dropped sockets or HTML error pages)
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error(`[BriefReady Server Error] ${req.method} ${req.originalUrl}:`, err);

      if (res.headersSent) {
        return;
      }

      if (err instanceof CommunicationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }

      const errObj = err as { status?: number; statusCode?: number; type?: string; message?: string };
      if (errObj?.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Invalid JSON request payload.' });
        return;
      }
      if (errObj?.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload is too large (max 256 KB).' });
        return;
      }

      const rawStatus = errObj?.statusCode || errObj?.status || 500;
      const safeStatus = safeApiStatus(rawStatus);
      const safeMessage =
        err instanceof Error && err.message
          ? err.message
          : 'An unexpected server error occurred. Please try again.';

      res.status(safeStatus).json({ error: safeMessage });
    }
  );

  const server = app.listen(PORT, HOST, () => {
    console.log(`SERVER_READY_${PORT}`);
  });

  server.on('error', (err) => {
    console.error('[BriefReady Server Listen Error]:', err);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[BriefReady Process] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[BriefReady Process] Uncaught exception:', err);
});

startServer().catch((err) => {
  console.error('Failed to start BriefReady server:', err);
  process.exit(1);
});
