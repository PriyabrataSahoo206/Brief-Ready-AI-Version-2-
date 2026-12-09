export interface CountryCodeOption {
  code: string;
  dialCode: string;
  label: string;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  { code: 'US', dialCode: '+1', label: 'US / CA (+1)' },
  { code: 'IN', dialCode: '+91', label: 'India (+91)' },
  { code: 'GB', dialCode: '+44', label: 'UK (+44)' },
  { code: 'AU', dialCode: '+61', label: 'Australia (+61)' },
  { code: 'DE', dialCode: '+49', label: 'Germany (+49)' },
  { code: 'FR', dialCode: '+33', label: 'France (+33)' },
  { code: 'SG', dialCode: '+65', label: 'Singapore (+65)' },
  { code: 'AE', dialCode: '+971', label: 'UAE (+971)' },
  { code: 'NL', dialCode: '+31', label: 'Netherlands (+31)' },
  { code: 'BR', dialCode: '+55', label: 'Brazil (+55)' },
  { code: 'JP', dialCode: '+81', label: 'Japan (+81)' },
  { code: 'ZA', dialCode: '+27', label: 'South Africa (+27)' },
];

const E164_REGEX = /^\+[1-9]\d{6,14}$/;
// Practical RFC 5322 email check without ReDoS backtracking
const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const OTP_REGEX = /^\d{4,10}$/;

/**
 * Strips whatsapp: prefix and formatting spaces/hyphens/parentheses from a phone number.
 */
export function normalizePhoneToE164(raw: string, fallbackDialCode?: string): string {
  const cleaned = raw.trim().replace(/^whatsapp:/i, '').replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  if (cleaned.startsWith('00')) {
    return `+${cleaned.slice(2)}`;
  }
  if (fallbackDialCode) {
    const digitsOnly = cleaned.replace(/^0+/, '');
    const dial = fallbackDialCode.startsWith('+') ? fallbackDialCode : `+${fallbackDialCode}`;
    return `${dial}${digitsOnly}`;
  }
  return cleaned;
}

export function isValidE164(phone: string): boolean {
  return E164_REGEX.test(phone.trim());
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  if (normalized.length > 254) return false;
  return EMAIL_REGEX.test(normalized);
}

export function isValidOtpCode(code: string): boolean {
  return OTP_REGEX.test(code.trim());
}

/**
 * Extracts a clean email address and optional display name from an RFC From header
 * such as `Dr. Maya Patel <maya@clinic.com>` or `maya@clinic.com`.
 */
export function parseEmailHeaderAddress(fromHeader: string): {
  email: string;
  displayName: string;
} {
  const trimmed = (fromHeader || '').trim();
  const angleMatch = /^(.*?)<([^<>]+)>$/.exec(trimmed);
  if (angleMatch) {
    const displayName = angleMatch[1].trim().replace(/^["']|["']$/g, '');
    const email = normalizeEmail(angleMatch[2]);
    return { email, displayName };
  }
  const email = normalizeEmail(trimmed);
  return { email, displayName: '' };
}

/**
 * Formats a WhatsApp Twilio sender/recipient string (`whatsapp:+1415...`).
 */
export function toTwilioWhatsAppAddress(e164: string): string {
  const normalized = normalizePhoneToE164(e164);
  return `whatsapp:${normalized}`;
}

/**
 * Plain-text to safe HTML email body converter (escapes all HTML entities before wrapping paragraphs).
 */
export function formatPlainTextToSafeEmailHtml(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const paragraphs = escaped
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px 0;line-height:1.6;">${p.replace(/\n/g, '<br />')}</p>`)
    .join('');

  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;color:#0f172a;max-width:640px;">${paragraphs}</div>`;
}

/**
 * Generates a deterministic, human-readable tracking token (e.g. `BR-A1B2C3D4`)
 * from a persisted brief UUID for email subject and Reply-To tracking.
 */
export function getBriefTrackingCode(briefId: string): string {
  const clean = (briefId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = (clean.slice(0, 8) || '00000000').padEnd(8, '0');
  return `BR-${suffix}`;
}

/**
 * Ensures the outbound email subject includes the structured `[BriefReady #BR-XXXXXXXX]` token.
 */
export function formatTrackedEmailSubject(rawSubject: string, briefId: string): string {
  const code = getBriefTrackingCode(briefId);
  const tag = `[BriefReady #${code}]`;
  const trimmed = (rawSubject || '').trim();
  if (!trimmed) {
    return `Project Clarifications ${tag}`;
  }
  const existingPattern = new RegExp(`\\[BriefReady\\s*#${code}\\]`, 'i');
  if (existingPattern.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed} ${tag}`;
}

/**
 * Extracts a structured Brief tracking code (`BR-XXXXXXXX`) from an email subject,
 * Reply-To/To address (including plus-subaddressing), headers, or plain text body.
 */
export function extractBriefTrackingCode(...sources: Array<string | undefined>): string | null {
  for (const raw of sources) {
    if (!raw) continue;
    const bracketed = /\[BriefReady\s*#?(BR-[A-Z0-9]{6,12})\]/i.exec(raw);
    if (bracketed) {
      return bracketed[1].toUpperCase();
    }
    const plusAddr = /\+(br-[a-z0-9]{6,12})@/i.exec(raw);
    if (plusAddr) {
      return plusAddr[1].toUpperCase();
    }
    const standalone = /\b(BR-[A-Z0-9]{8})\b/i.exec(raw);
    if (standalone) {
      return standalone[1].toUpperCase();
    }
  }
  return null;
}

/**
 * Builds the structured Reply-To descriptor carrying the Brief tracking code.
 * Uses RFC 5233 `+br-xxxxxxxx` subaddressing when a dedicated SendGrid Inbound Parse
 * reply address is configured, and always includes `[BriefReady #BR-XXXXXXXX]` in the display name.
 */
export function buildBriefReplyTo(params: {
  briefId: string;
  inboundReplyToEnv?: string;
  fallbackReplyToEmail: string;
}): { email: string; name: string } {
  const code = getBriefTrackingCode(params.briefId);
  const displayName = `BriefReady [BriefReady #${code}]`;
  const dedicated = (params.inboundReplyToEnv || '').trim();

  if (dedicated && isValidEmail(dedicated)) {
    const [localPart, domain] = normalizeEmail(dedicated).split('@');
    const baseLocal = localPart.split('+')[0];
    return {
      email: `${baseLocal}+${code.toLowerCase()}@${domain}`,
      name: displayName,
    };
  }

  return {
    email: normalizeEmail(params.fallbackReplyToEmail),
    name: displayName,
  };
}

