import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getActiveEmailProvider,
  getGmailConfig,
  getSendGridConfig,
  toProxySafeProviderStatus,
} from './mailer';

test('getActiveEmailProvider prefers Gmail SMTP when GMAIL_USER + GMAIL_APP_PASSWORD are set and falls back to SendGrid only when Gmail is unset', () => {
  const prev = {
    GMAIL_USER: process.env.GMAIL_USER,
    GMAIL_APP_PASSWORD: process.env.GMAIL_APP_PASSWORD,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    SENDGRID_VERIFIED_SENDER: process.env.SENDGRID_VERIFIED_SENDER,
  };

  try {
    // 1. Both configured -> Gmail wins
    process.env.GMAIL_USER = 'ops@example.com';
    process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
    process.env.SENDGRID_API_KEY = 'SG.test-placeholder-key';
    process.env.SENDGRID_VERIFIED_SENDER = 'noreply@example.com';
    assert.equal(getActiveEmailProvider(), 'gmail');
    assert.deepEqual(getGmailConfig(), {
      user: 'ops@example.com',
      pass: 'abcdefghijklmnop',
    });

    // 2. Gmail unset -> SendGrid fallback
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
    assert.equal(getActiveEmailProvider(), 'sendgrid');
    assert.deepEqual(getSendGridConfig(), {
      apiKey: 'SG.test-placeholder-key',
      from: 'noreply@example.com',
    });

    // 3. Neither set -> none
    delete process.env.SENDGRID_API_KEY;
    delete process.env.SENDGRID_VERIFIED_SENDER;
    assert.equal(getActiveEmailProvider(), 'none');
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('toProxySafeProviderStatus maps 403/502/503/504 to 424 so reverse proxies do not return HTML pages', () => {
  assert.equal(toProxySafeProviderStatus(403), 424);
  assert.equal(toProxySafeProviderStatus(502), 424);
  assert.equal(toProxySafeProviderStatus(503), 424);
  assert.equal(toProxySafeProviderStatus(504), 424);
  assert.equal(toProxySafeProviderStatus(400), 400);
  assert.equal(toProxySafeProviderStatus(429), 429);
});

test('getGmailConfig and getSendGridConfig strip wrapping quotes, hyphens, and zero-width characters', () => {
  const prev = {
    GMAIL_USER: process.env.GMAIL_USER,
    GMAIL_APP_PASSWORD: process.env.GMAIL_APP_PASSWORD,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    SENDGRID_VERIFIED_SENDER: process.env.SENDGRID_VERIFIED_SENDER,
  };

  try {
    process.env.GMAIL_USER = ' "<founder@example.com>" ';
    process.env.GMAIL_APP_PASSWORD = ' "abcd-efgh\u200B ijkl-mnop" ';
    process.env.SENDGRID_API_KEY = " 'SG.clean-key-123' ";
    process.env.SENDGRID_VERIFIED_SENDER = ' "<noreply@example.com>" ';

    assert.deepEqual(getGmailConfig(), {
      user: 'founder@example.com',
      pass: 'abcdefghijklmnop',
    });
    assert.deepEqual(getSendGridConfig(), {
      apiKey: 'SG.clean-key-123',
      from: 'noreply@example.com',
    });
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
