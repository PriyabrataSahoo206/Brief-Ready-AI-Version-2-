import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBriefReplyTo,
  extractBriefTrackingCode,
  formatPlainTextToSafeEmailHtml,
  formatTrackedEmailSubject,
  getBriefTrackingCode,
  isValidE164,
  isValidEmail,
  isValidOtpCode,
  normalizeEmail,
  normalizePhoneToE164,
  parseEmailHeaderAddress,
  toTwilioWhatsAppAddress,
} from './contactValidation';

test('normalizePhoneToE164 and isValidE164 handle E.164, whatsapp: prefix, and country dial codes', () => {
  assert.equal(normalizePhoneToE164('whatsapp:+91 98765-43210'), '+919876543210');
  assert.equal(normalizePhoneToE164('(415) 555-2671', '+1'), '+14155552671');
  assert.equal(normalizePhoneToE164('09876543210', '+91'), '+919876543210');
  assert.equal(isValidE164('+919876543210'), true);
  assert.equal(isValidE164('+14155552671'), true);
  assert.equal(isValidE164('9876543210'), false);
  assert.equal(isValidE164('+0123456789'), false);
  assert.equal(isValidE164('+123'), false);
  assert.equal(toTwilioWhatsAppAddress('+14155552671'), 'whatsapp:+14155552671');
});

test('isValidEmail and normalizeEmail enforce RFC-style email format', () => {
  assert.equal(normalizeEmail('  Maya.Patel@Clinic.ORG '), 'maya.patel@clinic.org');
  assert.equal(isValidEmail('maya.patel@clinic.org'), true);
  assert.equal(isValidEmail('dev+brief@agency.co.uk'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('missing@tld'), false);
  assert.equal(isValidEmail('@example.com'), false);
});

test('isValidOtpCode accepts numeric OTP codes and rejects non-numeric or too-short values', () => {
  assert.equal(isValidOtpCode('482910'), true);
  assert.equal(isValidOtpCode('1234'), true);
  assert.equal(isValidOtpCode('12ab56'), false);
  assert.equal(isValidOtpCode('12'), false);
});

test('parseEmailHeaderAddress extracts clean address and display name', () => {
  assert.deepEqual(parseEmailHeaderAddress('"Dr. Maya Patel" <Maya@Clinic.com>'), {
    email: 'maya@clinic.com',
    displayName: 'Dr. Maya Patel',
  });
  assert.deepEqual(parseEmailHeaderAddress('client@studio.io'), {
    email: 'client@studio.io',
    displayName: '',
  });
});

test('formatPlainTextToSafeEmailHtml escapes HTML injection characters cleanly', () => {
  const html = formatPlainTextToSafeEmailHtml('Hello <script>alert(1)</script>\n\nLine 2 & "quote"');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&amp; &quot;quote&quot;'));
});

test('Brief tracking helpers format subjects, build Reply-To headers, and extract tracking tokens', () => {
  const briefId = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
  const code = getBriefTrackingCode(briefId);
  assert.equal(code, 'BR-A1B2C3D4');

  const tracked = formatTrackedEmailSubject('Project Clarifications — Website', briefId);
  assert.equal(tracked, 'Project Clarifications — Website [BriefReady #BR-A1B2C3D4]');
  // Calling twice does not duplicate the tag
  assert.equal(formatTrackedEmailSubject(tracked, briefId), tracked);

  // Dedicated inbound Reply-To uses plus-subaddressing
  const withDedicated = buildBriefReplyTo({
    briefId,
    inboundReplyToEnv: 'replies@parse.briefready.app',
    fallbackReplyToEmail: 'sender@studio.dev',
  });
  assert.equal(withDedicated.email, 'replies+br-a1b2c3d4@parse.briefready.app');
  assert.equal(withDedicated.name, 'BriefReady [BriefReady #BR-A1B2C3D4]');

  // Fallback verified sender preserves exact email and embeds token in display name
  const withFallback = buildBriefReplyTo({
    briefId,
    fallbackReplyToEmail: 'Owner@Studio.DEV',
  });
  assert.equal(withFallback.email, 'owner@studio.dev');
  assert.equal(withFallback.name, 'BriefReady [BriefReady #BR-A1B2C3D4]');

  // Extraction across subject tag, plus-subaddressing, and standalone token
  assert.equal(extractBriefTrackingCode('Re: Clarifications [BriefReady #BR-A1B2C3D4]'), 'BR-A1B2C3D4');
  assert.equal(extractBriefTrackingCode('replies+br-a1b2c3d4@parse.briefready.app'), 'BR-A1B2C3D4');
  assert.equal(extractBriefTrackingCode('No tag here', 'Reference BR-9988AABB in body'), 'BR-9988AABB');
  assert.equal(extractBriefTrackingCode('Unrelated subject', 'hello@example.com'), null);
});
