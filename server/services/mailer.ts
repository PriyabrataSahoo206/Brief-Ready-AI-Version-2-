import {
  buildBriefReplyTo,
  formatPlainTextToSafeEmailHtml,
  formatTrackedEmailSubject,
  getBriefTrackingCode,
  normalizeEmail,
  normalizePhoneToE164,
} from '../../src/utils/contactValidation.ts';

export type EmailProviderKind = 'gmail' | 'sendgrid' | 'none';

/**
 * Maps HTTP statuses intercepted by upstream proxies (403, 502, 503, 504)
 * to 424 (Failed Dependency) so API clients always receive structured JSON errors
 * instead of reverse-proxy HTML error/warmup pages.
 */
export function toProxySafeProviderStatus(status: number): number {
  if (status === 403 || status === 502 || status === 503 || status === 504) {
    return 424;
  }
  return status >= 400 && status < 600 ? status : 424;
}

export class CommunicationError extends Error {
  statusCode: number;
  providerCode?: string | number;

  constructor(statusCode: number, message: string, providerCode?: string | number) {
    super(message);
    this.name = 'CommunicationError';
    this.statusCode = toProxySafeProviderStatus(statusCode);
    this.providerCode = providerCode;
  }
}

function isConfiguredValue(val: string | undefined): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.length > 0 && !trimmed.startsWith('MY_');
}

function stripWrappingQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function stripZeroWidthChars(val: string): string {
  return val.replace(/[\u200B-\u200D\uFEFF]/g, '');
}

let lastFailedGmailAuthFingerprint: string | null = null;

function getGmailAuthFingerprint(gmail: { user: string; pass: string }): string {
  return `${gmail.user.toLowerCase()}::${gmail.pass.length}::${gmail.pass.slice(0, 2)}::${gmail.pass.slice(-2)}`;
}

export function resetGmailAuthFailureCache(): void {
  lastFailedGmailAuthFingerprint = null;
}

export function getGmailConfig(): { user: string; pass: string } | null {
  const rawUser = process.env.GMAIL_USER;
  const rawPass = process.env.GMAIL_APP_PASSWORD;
  if (!isConfiguredValue(rawUser) || !isConfiguredValue(rawPass)) {
    return null;
  }
  const cleanUser = stripZeroWidthChars(stripWrappingQuotes(rawUser!))
    .replace(/^<|>$/g, '')
    .trim();
  const cleanPass = stripZeroWidthChars(stripWrappingQuotes(rawPass!)).replace(/[\s-]+/g, '');
  if (!cleanUser.includes('@') || !cleanPass) {
    return null;
  }
  return { user: cleanUser, pass: cleanPass };
}

export function getSendGridConfig(): { apiKey: string; from: string } | null {
  const rawKey = process.env.SENDGRID_API_KEY;
  const rawFrom = process.env.SENDGRID_VERIFIED_SENDER;
  if (!isConfiguredValue(rawKey) || !isConfiguredValue(rawFrom)) {
    return null;
  }
  const apiKey = stripZeroWidthChars(stripWrappingQuotes(rawKey!)).trim();
  const from = stripZeroWidthChars(stripWrappingQuotes(rawFrom!))
    .replace(/^<|>$/g, '')
    .trim();
  return { apiKey, from };
}

export function getTwilioSmsConfig(): {
  accountSid: string;
  authToken: string;
  fromNumber: string;
} | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim();
  if (
    !isConfiguredValue(accountSid) ||
    !isConfiguredValue(authToken) ||
    !isConfiguredValue(fromNumber)
  ) {
    return null;
  }
  return {
    accountSid: accountSid!,
    authToken: authToken!,
    fromNumber: normalizePhoneToE164(fromNumber!),
  };
}

export function getActiveEmailProvider(): EmailProviderKind {
  const preferred = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const sendGrid = getSendGridConfig();
  const gmail = getGmailConfig();
  if (preferred === 'sendgrid' && sendGrid) return 'sendgrid';
  if (gmail) {
    if (
      sendGrid &&
      lastFailedGmailAuthFingerprint &&
      lastFailedGmailAuthFingerprint === getGmailAuthFingerprint(gmail)
    ) {
      return 'sendgrid';
    }
    return 'gmail';
  }
  if (sendGrid) return 'sendgrid';
  return 'none';
}

async function loadNodemailer() {
  const mod = await import('nodemailer');
  return mod.default ?? mod;
}

async function loadSendGrid() {
  const mod = await import('@sendgrid/mail');
  return mod.default ?? mod;
}

async function loadTwilio() {
  const mod = await import('twilio');
  return mod.default ?? mod;
}

async function createGmailTransporter(gmail: { user: string; pass: string }) {
  const nodemailer = await loadNodemailer();
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: gmail.user,
      pass: gmail.pass,
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 15_000,
  });
}

function formatGmailError(err: unknown): CommunicationError {
  if (err instanceof CommunicationError) return err;

  const mailErr = err as {
    code?: string;
    responseCode?: number;
    message?: string;
  };

  if (mailErr?.code === 'EAUTH' || mailErr?.responseCode === 535) {
    return new CommunicationError(
      424,
      'Gmail SMTP authentication failed. Verify GMAIL_USER and your 16-character GMAIL_APP_PASSWORD in Settings > Secrets.',
      mailErr.responseCode ?? mailErr.code
    );
  }

  if (
    mailErr?.code === 'ETIMEDOUT' ||
    mailErr?.code === 'ESOCKET' ||
    mailErr?.code === 'ECONNECTION'
  ) {
    return new CommunicationError(
      424,
      `Gmail SMTP connection timed out (${mailErr.code}). Please try again.`,
      mailErr.code
    );
  }

  const rawDetail = mailErr?.message || 'Gmail SMTP email delivery failed.';
  const sanitizedDetail = rawDetail.replace(/([A-Za-z0-9]{16,})/g, '[redacted]');
  return new CommunicationError(424, `Gmail SMTP error: ${sanitizedDetail}`, mailErr?.code);
}

function formatSendGridError(err: unknown): CommunicationError {
  if (err instanceof CommunicationError) return err;

  const sgErr = err as {
    code?: number;
    message?: string;
    response?: { statusCode?: number; body?: { errors?: Array<{ message?: string; field?: string }> } };
  };
  const status = sgErr?.response?.statusCode || sgErr?.code || 424;
  const detail =
    sgErr?.response?.body?.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
    sgErr?.message ||
    'SendGrid email delivery failed.';

  if (status === 401) {
    return new CommunicationError(
      424,
      `SendGrid API key rejected (401): ${detail}. Verify SENDGRID_API_KEY in Settings > Secrets.`,
      401
    );
  }

  if (status === 403 || /sender identity|from address|verified/i.test(detail)) {
    return new CommunicationError(
      424,
      `SendGrid sender verification failed (403): ${detail}. Verify SENDGRID_VERIFIED_SENDER in SendGrid Sender Authentication and Settings > Secrets.`,
      403
    );
  }

  return new CommunicationError(424, `SendGrid error: ${detail}`, status);
}

function validateSendGridConfig(cfg: { apiKey: string; from: string }): void {
  if (!cfg.apiKey.startsWith('SG.')) {
    throw new CommunicationError(
      424,
      'SENDGRID_API_KEY format appears invalid (expected a key starting with "SG."). Check Settings > Secrets.'
    );
  }
  if (!cfg.from.includes('@')) {
    throw new CommunicationError(
      424,
      'SENDGRID_VERIFIED_SENDER must be a verified email address (e.g. noreply@yourdomain.com). Check Settings > Secrets.'
    );
  }
}

async function sendViaSendGrid(params: {
  sendGrid: { apiKey: string; from: string };
  to: string;
  subject: string;
  text: string;
  html: string;
  replyToObj?: { email: string; name?: string };
  headers?: Record<string, string>;
}): Promise<{ messageId: string; from: string }> {
  validateSendGridConfig(params.sendGrid);
  const sgMail = await loadSendGrid();
  sgMail.setApiKey(params.sendGrid.apiKey);
  try {
    const [response] = await sgMail.send({
      to: params.to,
      from: params.sendGrid.from,
      ...(params.replyToObj ? { replyTo: params.replyToObj } : {}),
      subject: params.subject,
      text: params.text,
      html: params.html,
      ...(params.headers ? { headers: params.headers } : {}),
    });

    const headers = response.headers as Record<string, string | undefined>;
    const messageId =
      headers['x-message-id'] || headers['X-Message-Id'] || `sg-${Date.now()}`;

    return { messageId, from: params.sendGrid.from };
  } catch (err: unknown) {
    throw formatSendGridError(err);
  }
}

/**
 * Dispatches a live 6-digit verification OTP email (5-minute expiration).
 * Uses direct Gmail SMTP first unless EMAIL_PROVIDER=sendgrid, and automatically fails over
 * to configured SendGrid if Gmail SMTP authentication or connectivity fails.
 */
export async function sendEmailOtpMessage(
  toEmail: string,
  emailOtp: string,
  purposeLabel = 'Verification Code'
): Promise<{ messageId: string; from: string; provider: 'gmail' | 'sendgrid' }> {
  const safeCode = emailOtp.replace(/[^0-9]/g, '');
  const normalizedTo = normalizeEmail(toEmail);
  const subject = `Your BriefReady ${purposeLabel}`;

  const textBody = [
    `Your BriefReady ${purposeLabel}`,
    '',
    `Verification code: ${safeCode}`,
    '',
    'This code expires in 5 minutes and allows up to 5 verification attempts.',
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  const htmlBody = [
    '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif; max-width: 480px; margin: 0 auto; color: #0f172a; line-height: 1.55;">',
    `<h2 style="font-size: 18px; font-weight: 700; margin: 0 0 12px 0; color: #0f172a;">BriefReady ${purposeLabel}</h2>`,
    '<p style="font-size: 14px; color: #475569; margin: 0 0 18px 0;">Enter the 6-digit code below to continue in BriefReady:</p>',
    `<div style="font-family: \'IBM Plex Mono\', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 28px; font-weight: 700; letter-spacing: 0.25em; padding: 14px 18px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; text-align: center; color: #0f172a;">${safeCode}</div>`,
    '<p style="font-size: 12px; color: #64748b; margin: 18px 0 0 0;">This code expires in 5 minutes (maximum 5 attempts). If you did not request this code, you can safely ignore this email.</p>',
    '</div>',
  ].join('');

  const preferred = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const hasGmailUser = isConfiguredValue(process.env.GMAIL_USER);
  const gmail = getGmailConfig();
  const sendGrid = getSendGridConfig();

  if (preferred === 'sendgrid' && sendGrid) {
    const sgRes = await sendViaSendGrid({
      sendGrid,
      to: normalizedTo,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return { ...sgRes, provider: 'sendgrid' };
  }

  const skipGmailDueToPriorAuthFailure = Boolean(
    gmail &&
      sendGrid &&
      lastFailedGmailAuthFingerprint &&
      lastFailedGmailAuthFingerprint === getGmailAuthFingerprint(gmail)
  );

  let gmailFailure: CommunicationError | null = null;
  if (hasGmailUser && !skipGmailDueToPriorAuthFailure) {
    if (!gmail) {
      gmailFailure = new CommunicationError(
        424,
        'GMAIL_USER is set, but GMAIL_APP_PASSWORD is missing or invalid. Add your 16-character Gmail App Password in Settings > Secrets.'
      );
    } else {
      const transporter = await createGmailTransporter(gmail);
      try {
        const info = await transporter.sendMail({
          from: `"BriefReady" <${gmail.user}>`,
          to: normalizedTo,
          subject,
          text: textBody,
          html: htmlBody,
        });
        lastFailedGmailAuthFingerprint = null;
        return {
          messageId: info.messageId || `gmail-otp-${Date.now()}`,
          from: gmail.user,
          provider: 'gmail',
        };
      } catch (err: unknown) {
        gmailFailure = formatGmailError(err);
        if (gmailFailure.providerCode === 535 || gmailFailure.providerCode === 'EAUTH') {
          lastFailedGmailAuthFingerprint = getGmailAuthFingerprint(gmail);
        }
        if (!sendGrid) {
          console.warn('[BriefReady Mailer] Gmail SMTP OTP failed:', gmailFailure.message);
        }
      }
    }
  }

  if (sendGrid) {
    try {
      const sgRes = await sendViaSendGrid({
        sendGrid,
        to: normalizedTo,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return { ...sgRes, provider: 'sendgrid' };
    } catch (err: unknown) {
      const sgFailure = formatSendGridError(err);
      if (gmailFailure) {
        throw new CommunicationError(
          424,
          `${sgFailure.message} (Primary Gmail SMTP also failed: ${gmailFailure.message})`
        );
      }
      throw sgFailure;
    }
  }

  if (gmailFailure) {
    throw gmailFailure;
  }

  throw new CommunicationError(
    424,
    'Live Email OTP delivery is not configured yet. Add GMAIL_USER + GMAIL_APP_PASSWORD (or SENDGRID_API_KEY + SENDGRID_VERIFIED_SENDER) in Settings > Secrets, or continue with Google Sign-In.'
  );
}

/**
 * Dispatches a live 6-digit SMS OTP via Twilio SMS (5-minute expiration).
 * Never simulates fake OTPs — throws 424 with setup instructions if Twilio credentials are absent.
 */
export async function sendSmsOtpMessage(
  toPhoneE164: string,
  smsOtp: string
): Promise<{ messageId: string; from: string; provider: 'twilio' }> {
  const twilioCfg = getTwilioSmsConfig();
  if (!twilioCfg) {
    throw new CommunicationError(
      424,
      'Live Mobile SMS OTP delivery is not configured yet. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in Settings > Secrets, or sign in with Email OTP / Google.'
    );
  }

  const safeCode = smsOtp.replace(/[^0-9]/g, '');
  const normalizedTo = normalizePhoneToE164(toPhoneE164);

  try {
    const twilioMod = await loadTwilio();
    const client = twilioMod(twilioCfg.accountSid, twilioCfg.authToken);
    const msg = await client.messages.create({
      from: twilioCfg.fromNumber,
      to: normalizedTo,
      body: `Your BriefReady verification code is ${safeCode}. It expires in 5 minutes.`,
    });
    return {
      messageId: msg.sid || `twilio-sms-${Date.now()}`,
      from: twilioCfg.fromNumber,
      provider: 'twilio',
    };
  } catch (err: unknown) {
    const twErr = err as { status?: number; code?: number; message?: string };
    throw new CommunicationError(
      424,
      `Twilio SMS delivery error: ${twErr?.message || 'Unable to deliver SMS verification code.'}`,
      twErr?.code
    );
  }
}

export async function sendLiveClientEmail(params: {
  briefId: string;
  toEmail: string;
  subject: string;
  text: string;
  replyToEmail: string;
}): Promise<{
  messageId: string;
  from: string;
  trackedSubject: string;
  replyTo: string;
  briefCode: string;
  provider: 'gmail' | 'sendgrid';
}> {
  const briefCode = getBriefTrackingCode(params.briefId);
  const trackedSubject = formatTrackedEmailSubject(params.subject, params.briefId);
  const normalizedTo = normalizeEmail(params.toEmail);
  const safeHtml = formatPlainTextToSafeEmailHtml(params.text);

  const preferred = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const hasGmailUser = isConfiguredValue(process.env.GMAIL_USER);
  const gmail = getGmailConfig();
  const sendGrid = getSendGridConfig();

  const trySendGrid = async () => {
    if (!sendGrid) return null;
    const replyToObj = buildBriefReplyTo({
      briefId: params.briefId,
      inboundReplyToEnv: process.env.SENDGRID_INBOUND_REPLY_TO,
      fallbackReplyToEmail: params.replyToEmail || sendGrid.from,
    });
    const sgRes = await sendViaSendGrid({
      sendGrid,
      to: normalizedTo,
      subject: trackedSubject,
      text: params.text,
      html: safeHtml,
      replyToObj,
      headers: {
        'X-BriefReady-Brief-Id': briefCode,
      },
    });
    return {
      messageId: sgRes.messageId,
      from: sgRes.from,
      trackedSubject,
      replyTo: replyToObj.email,
      briefCode,
      provider: 'sendgrid' as const,
    };
  };

  if (preferred === 'sendgrid' && sendGrid) {
    const sgOut = await trySendGrid();
    if (sgOut) return sgOut;
  }

  const skipGmailDueToPriorAuthFailure = Boolean(
    gmail &&
      sendGrid &&
      lastFailedGmailAuthFingerprint &&
      lastFailedGmailAuthFingerprint === getGmailAuthFingerprint(gmail)
  );

  let gmailFailure: CommunicationError | null = null;
  if (hasGmailUser && !skipGmailDueToPriorAuthFailure) {
    if (!gmail) {
      gmailFailure = new CommunicationError(
        424,
        'GMAIL_USER is set, but GMAIL_APP_PASSWORD is missing or invalid. Add your Gmail App Password in Settings > Secrets.'
      );
    } else {
      const replyToAddress = params.replyToEmail?.trim() || gmail.user;
      const transporter = await createGmailTransporter(gmail);
      try {
        const info = await transporter.sendMail({
          from: `"BriefReady" <${gmail.user}>`,
          to: normalizedTo,
          replyTo: replyToAddress,
          subject: trackedSubject,
          text: params.text,
          html: safeHtml,
          headers: {
            'X-BriefReady-Brief-Id': briefCode,
          },
        });
        lastFailedGmailAuthFingerprint = null;
        return {
          messageId: info.messageId || `gmail-${Date.now()}`,
          from: gmail.user,
          trackedSubject,
          replyTo: replyToAddress,
          briefCode,
          provider: 'gmail',
        };
      } catch (err: unknown) {
        gmailFailure = formatGmailError(err);
        if (gmailFailure.providerCode === 535 || gmailFailure.providerCode === 'EAUTH') {
          lastFailedGmailAuthFingerprint = getGmailAuthFingerprint(gmail);
        }
        if (!sendGrid) {
          console.warn('[BriefReady Mailer] Gmail SMTP client email failed:', gmailFailure.message);
        }
      }
    }
  }

  if (sendGrid) {
    try {
      const sgOut = await trySendGrid();
      if (sgOut) return sgOut;
    } catch (err: unknown) {
      const sgFailure = formatSendGridError(err);
      if (gmailFailure) {
        throw new CommunicationError(
          424,
          `${sgFailure.message} (Primary Gmail SMTP also failed: ${gmailFailure.message})`
        );
      }
      throw sgFailure;
    }
  }

  if (gmailFailure) {
    throw gmailFailure;
  }

  throw new CommunicationError(
    424,
    'No live email transport is configured. Set GMAIL_USER + GMAIL_APP_PASSWORD (or SENDGRID_API_KEY + SENDGRID_VERIFIED_SENDER) in Settings > Secrets.'
  );
}

export const sendLiveSendGridEmail = sendLiveClientEmail;
