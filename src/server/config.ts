import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { EnvVarCheck, SystemConfigStatus } from '../types/brief.ts';

const EPHEMERAL_FALLBACK_JWT_SECRET = crypto.randomBytes(32).toString('hex');

function isPresent(name: string): boolean {
  const val = process.env[name];
  return typeof val === 'string' && val.trim().length > 0 && !val.trim().startsWith('MY_');
}

export function getJwtSecret(): string {
  if (isPresent('JWT_SECRET')) {
    return process.env.JWT_SECRET!.trim();
  }
  return EPHEMERAL_FALLBACK_JWT_SECRET;
}

function isValidHttpUrl(value: string | undefined): string | null {
  if (!value || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function getWebhookBaseUrl(): string {
  const raw =
    isValidHttpUrl(isPresent('PUBLIC_WEBHOOK_BASE_URL') ? process.env.PUBLIC_WEBHOOK_BASE_URL : '') ||
    isValidHttpUrl(isPresent('APP_URL') ? process.env.APP_URL : '') ||
    'http://localhost:3000';
  return raw.trim().replace(/\/+$/, '');
}

export function isFirebaseConfigured(): boolean {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return false;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      apiKey?: string;
    };
    return Boolean(raw.projectId && raw.apiKey);
  } catch {
    return false;
  }
}

export function getSystemConfigStatus(): SystemConfigStatus {
  const gmailUserSet = isPresent('GMAIL_USER');
  const gmailPassSet = isPresent('GMAIL_APP_PASSWORD');
  const gmailReady = gmailUserSet && gmailPassSet;

  const sendGridKeySet = isPresent('SENDGRID_API_KEY');
  const sendGridSenderSet = isPresent('SENDGRID_VERIFIED_SENDER');
  const sendGridReady = sendGridKeySet && sendGridSenderSet;

  const twilioSidSet = isPresent('TWILIO_ACCOUNT_SID');
  const twilioTokenSet = isPresent('TWILIO_AUTH_TOKEN');
  const twilioFromSet = isPresent('TWILIO_FROM_NUMBER');
  const twilioReady = twilioSidSet && twilioTokenSet && twilioFromSet;

  const preferredProvider = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const activeEmailProvider: 'gmail' | 'sendgrid' | 'none' =
    preferredProvider === 'sendgrid' && sendGridReady
      ? 'sendgrid'
      : gmailReady
      ? 'gmail'
      : sendGridReady
      ? 'sendgrid'
      : 'none';
  const emailReady = gmailReady || sendGridReady;
  const smsOtpReady = twilioReady;
  const firebaseReady = isFirebaseConfigured();
  const jwtReady = isPresent('JWT_SECRET');

  const useSendGridVars = !gmailUserSet && !gmailPassSet && (sendGridKeySet || sendGridSenderSet);

  const emailVars: EnvVarCheck[] = useSendGridVars
    ? [
        {
          key: 'SENDGRID_API_KEY',
          configured: sendGridKeySet,
          purpose: 'SendGrid API key for live Email OTPs and client emails',
        },
        {
          key: 'SENDGRID_VERIFIED_SENDER',
          configured: sendGridSenderSet,
          purpose: 'Verified SendGrid From email address',
        },
      ]
    : [
        {
          key: 'GMAIL_USER',
          configured: gmailUserSet,
          purpose: 'Direct Gmail SMTP account for live Email OTPs and client emails',
        },
        {
          key: 'GMAIL_APP_PASSWORD',
          configured: gmailPassSet,
          purpose: '16-character Google App Password for Gmail SMTP authentication',
        },
      ];

  const variables: EnvVarCheck[] = [
    ...emailVars,
    {
      key: 'TWILIO_ACCOUNT_SID',
      configured: twilioSidSet,
      purpose: 'Twilio Account SID for live Mobile SMS 6-digit OTPs',
    },
    {
      key: 'TWILIO_AUTH_TOKEN',
      configured: twilioTokenSet,
      purpose: 'Twilio Auth Token for Mobile SMS delivery',
    },
    {
      key: 'TWILIO_FROM_NUMBER',
      configured: twilioFromSet,
      purpose: 'Twilio E.164 SMS sender phone number',
    },
    {
      key: 'JWT_SECRET',
      configured: jwtReady,
      purpose: 'Signing secret for HTTP-only authenticated session cookies',
    },
  ];

  const allConfigured = emailReady && jwtReady;
  const webhookBaseUrl = getWebhookBaseUrl();

  return {
    allConfigured,
    whatsappPaused: !twilioReady,
    emailReady,
    smsOtpReady,
    twilioReady,
    firebaseReady,
    activeEmailProvider,
    sendGridReady,
    gmailReady,
    jwtReady,
    webhookBaseUrl,
    sendGridInboundWebhookUrl: `${webhookBaseUrl}/api/webhooks/sendgrid/inbound`,
    variables,
  };
}

export function logStartupConfigStatus() {
  const status = getSystemConfigStatus();
  const missing = status.variables.filter((v) => !v.configured).map((v) => v.key);
  if (status.gmailReady) {
    console.log(
      '[BriefReady Config] Live Gmail SMTP active (GMAIL_USER + GMAIL_APP_PASSWORD).'
    );
  } else if (status.sendGridReady) {
    console.log(
      '[BriefReady Config] Live SendGrid Email active (GMAIL_USER not set).'
    );
  } else {
    console.warn(
      `[BriefReady Config] Email OTP transport not yet configured (missing Email credentials). Missing env vars: ${missing.join(', ')}.`
    );
  }
  if (status.twilioReady) {
    console.log('[BriefReady Config] Live Twilio SMS OTP delivery active.');
  }
  if (status.firebaseReady) {
    console.log('[BriefReady Config] Firebase Auth + Cloud Firestore configuration active.');
  }
}
