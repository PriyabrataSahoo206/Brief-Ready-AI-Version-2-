import assert from 'node:assert/strict';
import test from 'node:test';
import { BriefReadyDatabase } from './db';
import {
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MS,
  generateOtpCode,
  hashOtpCode,
  normalizeOtpCode,
  normalizeOtpEmail,
  signOtpToken,
  verifyOtpToken,
} from './otp';

test('generateOtpCode produces cryptographically random 6-digit numeric codes', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 50; i += 1) {
    const code = generateOtpCode();
    assert.match(code, /^[1-9]\d{5}$/);
    const num = Number(code);
    assert.ok(num >= 100000 && num <= 999999);
    seen.add(code);
  }
  assert.ok(seen.size > 40, 'Expected high randomness across 50 generated 6-digit OTPs');
});

test('hashOtpCode namespaces SHA-256 digests by channel and destination', () => {
  const emailHash = hashOtpCode('email', 'user@example.com', '482913');
  const waHash = hashOtpCode('whatsapp', '+14155551234', '482913');
  const otherEmailHash = hashOtpCode('email', 'other@example.com', '482913');

  assert.equal(emailHash.length, 64);
  assert.notEqual(emailHash, waHash);
  assert.notEqual(emailHash, otherEmailHash);
});

test('SQLite OTP store enforces SHA-256 verification, 10-min expiry, and max 5 attempts', () => {
  const db = new BriefReadyDatabase(':memory:');
  try {
    const startMs = 1_700_000_000_000;
    const code = generateOtpCode();

    db.saveOtpChallenge({
      channel: 'whatsapp',
      target: '+919876543210',
      code,
      nowMs: startMs,
    });

    // Wrong code decrements remaining attempts
    const bad1 = db.verifyOtpChallenge({
      channel: 'whatsapp',
      target: '+919876543210',
      code: code === '111111' ? '222222' : '111111',
      nowMs: startMs + 1000,
    });
    assert.equal(bad1.approved, false);
    assert.equal(bad1.reason, 'invalid');
    assert.equal(bad1.remainingAttempts, OTP_MAX_ATTEMPTS - 1);

    // Valid code with consumeOnMatch=false approves without deleting (dual-channel signup)
    const peekOk = db.verifyOtpChallenge({
      channel: 'whatsapp',
      target: '+919876543210',
      code,
      consumeOnMatch: false,
      nowMs: startMs + 2000,
    });
    assert.equal(peekOk.approved, true);

    // Valid code with consumeOnMatch=true approves and deletes so replay fails
    const ok = db.verifyOtpChallenge({
      channel: 'whatsapp',
      target: '+919876543210',
      code,
      consumeOnMatch: true,
      nowMs: startMs + 3000,
    });
    assert.equal(ok.approved, true);

    const replay = db.verifyOtpChallenge({
      channel: 'whatsapp',
      target: '+919876543210',
      code,
      nowMs: startMs + 4000,
    });
    assert.equal(replay.approved, false);
    assert.equal(replay.reason, 'not_found');

    // Expiration after 10 minutes
    const expCode = generateOtpCode();
    db.saveOtpChallenge({
      channel: 'email',
      target: 'founder@agency.io',
      code: expCode,
      nowMs: startMs,
    });
    const expired = db.verifyOtpChallenge({
      channel: 'email',
      target: 'founder@agency.io',
      code: expCode,
      nowMs: startMs + OTP_TTL_MS + 1,
    });
    assert.equal(expired.approved, false);
    assert.equal(expired.reason, 'expired');

    // Max 5 failed attempts locks out and invalidates the OTP
    const lockCode = generateOtpCode();
    const wrongCode = lockCode === '999999' ? '888888' : '999999';
    db.saveOtpChallenge({
      channel: 'email',
      target: 'lock@agency.io',
      code: lockCode,
      nowMs: startMs,
    });
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const r = db.verifyOtpChallenge({
        channel: 'email',
        target: 'lock@agency.io',
        code: wrongCode,
        nowMs: startMs + attempt * 1000,
      });
      assert.equal(r.approved, false);
      assert.equal(r.reason, 'invalid');
      assert.equal(r.remainingAttempts, OTP_MAX_ATTEMPTS - attempt);
    }
    const fifth = db.verifyOtpChallenge({
      channel: 'email',
      target: 'lock@agency.io',
      code: wrongCode,
      nowMs: startMs + 6000,
    });
    assert.equal(fifth.approved, false);
    assert.equal(fifth.reason, 'max_attempts');
    assert.equal(fifth.remainingAttempts, 0);

    // Even the real code now fails because the challenge was invalidated
    const afterLock = db.verifyOtpChallenge({
      channel: 'email',
      target: 'lock@agency.io',
      code: lockCode,
      nowMs: startMs + 7000,
    });
    assert.equal(afterLock.approved, false);
    assert.equal(afterLock.reason, 'not_found');
  } finally {
    db.close();
  }
});

test('Inbound WhatsApp webhook marks phone verified only for matching sender and 6-digit code', () => {
  const db = new BriefReadyDatabase(':memory:');
  try {
    const startMs = 1_700_000_000_000;
    const code = generateOtpCode();
    const phone = '+919876543210';

    db.saveOtpChallenge({
      channel: 'whatsapp',
      target: phone,
      code,
      nowMs: startMs,
    });

    // Initially pending, not verified
    assert.deepEqual(db.getWhatsAppVerificationStatus({ phone, nowMs: startMs + 1000 }), {
      verified: false,
      pending: true,
      expired: false,
    });

    // Wrong sender phone with the exact code must NOT verify
    const wrongSender = db.verifyInboundWhatsAppAuthMessage({
      senderE164: '+919999999999',
      bodyText: code,
      nowMs: startMs + 2000,
    });
    assert.equal(wrongSender.matched, false);
    assert.equal(db.getWhatsAppVerificationStatus({ phone, nowMs: startMs + 2500 }).verified, false);

    // Wrong code from the real sender must NOT verify
    const wrongCode = code === '123456' ? '654321' : '123456';
    const wrongBody = db.verifyInboundWhatsAppAuthMessage({
      senderE164: phone,
      bodyText: `My code is ${wrongCode}`,
      nowMs: startMs + 3000,
    });
    assert.equal(wrongBody.matched, false);
    assert.equal(db.getWhatsAppVerificationStatus({ phone, nowMs: startMs + 3500 }).verified, false);

    // Exact code from the real sender (even inside a sentence) marks verified
    const ok = db.verifyInboundWhatsAppAuthMessage({
      senderE164: phone,
      bodyText: `BriefReady ${code}`,
      nowMs: startMs + 4000,
    });
    assert.equal(ok.matched, true);
    assert.deepEqual(db.getWhatsAppVerificationStatus({ phone, nowMs: startMs + 4500 }), {
      verified: true,
      pending: false,
      expired: false,
    });

    // After 10 minutes, even a verified challenge expires
    assert.deepEqual(
      db.getWhatsAppVerificationStatus({ phone, nowMs: startMs + OTP_TTL_MS + 10 }),
      { verified: false, pending: false, expired: true }
    );
  } finally {
    db.close();
  }
});

test('normalizeOtpEmail and normalizeOtpCode handle casing, whitespace, and numeric codes', () => {
  assert.equal(normalizeOtpEmail('  Alice.Founder@Agency.IO  '), 'alice.founder@agency.io');
  assert.equal(normalizeOtpEmail(null), '');
  assert.equal(normalizeOtpCode(' 482 913 \n'), '482913');
  assert.equal(normalizeOtpCode(482913), '482913');
  assert.equal(normalizeOtpCode(undefined), '');

  // hashOtpCode produces identical digest regardless of email casing or code spacing
  assert.equal(
    hashOtpCode('email', 'Founder@Agency.IO ', '482 913 '),
    hashOtpCode('email', 'founder@agency.io', '482913')
  );
});

test('signOtpToken and verifyOtpToken support restart-proof stateless HMAC verification without leaking code', () => {
  const secret = 'test-signing-secret-for-unit-test-only';
  const startMs = 1_750_000_000_000;
  const expiresAt = startMs + OTP_TTL_MS;
  const code = '739204';

  const token = signOtpToken({
    email: '  Priya@BriefReady.DEV ',
    code,
    expiresAt,
    secret,
  });

  // Token must NOT expose the 6-digit OTP code in raw or base64url-decoded form
  assert.equal(token.includes(code), false);
  const decodedPayload = Buffer.from(token, 'base64url').toString('utf8');
  assert.equal(decodedPayload.includes(code), false);

  // Verifies with different email casing, internal spaces, and numeric code (no DB required)
  const okWithSpacedString = verifyOtpToken({
    email: 'PRIYA@BRIEFREADY.DEV',
    code: ' 739 204 ',
    otpToken: token,
    secret,
    nowMs: startMs + 5000,
  });
  assert.equal(okWithSpacedString.valid, true);

  const okWithNumber = verifyOtpToken({
    email: 'priya@briefready.dev',
    code: 739204,
    otpToken: token,
    secret,
    nowMs: startMs + 10_000,
  });
  assert.equal(okWithNumber.valid, true);

  // Wrong code rejected
  const wrongCode = verifyOtpToken({
    email: 'priya@briefready.dev',
    code: '739205',
    otpToken: token,
    secret,
    nowMs: startMs + 5000,
  });
  assert.equal(wrongCode.valid, false);
  if (!wrongCode.valid) assert.equal(wrongCode.reason, 'invalid');

  // Wrong email rejected
  const wrongEmail = verifyOtpToken({
    email: 'other@briefready.dev',
    code,
    otpToken: token,
    secret,
    nowMs: startMs + 5000,
  });
  assert.equal(wrongEmail.valid, false);
  if (!wrongEmail.valid) assert.equal(wrongEmail.reason, 'invalid');

  // Expired token rejected
  const expired = verifyOtpToken({
    email: 'priya@briefready.dev',
    code,
    otpToken: token,
    secret,
    nowMs: expiresAt + 1,
  });
  assert.equal(expired.valid, false);
  if (!expired.valid) assert.equal(expired.reason, 'expired');

  // Tampered token rejected
  const tampered = verifyOtpToken({
    email: 'priya@briefready.dev',
    code,
    otpToken: `${token.slice(0, -2)}AA`,
    secret,
    nowMs: startMs + 5000,
  });
  assert.equal(tampered.valid, false);
});

