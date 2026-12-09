import test from 'node:test';
import assert from 'node:assert/strict';
import {
  META_GRAPH_API_VERSION,
  WhatsAppCloudService,
  WhatsAppSyncStore,
  buildWaMeFallbackUrl,
  formatTrackedWhatsAppMessage,
  isMetaOutside24hWindowError,
  isValidMetaPhoneNumberId,
  normalizeWhatsAppNumber,
  parseMetaWebhookPayload,
  verifyMetaWebhookChallenge,
} from './whatsappCloudService.ts';

test('normalizeWhatsAppNumber converts E.164 and digits cleanly and rejects invalid numbers', () => {
  const withPlus = normalizeWhatsAppNumber('+1 (415) 555-2671');
  assert.equal(withPlus.valid, true);
  if (withPlus.valid) {
    assert.equal(withPlus.waId, '14155552671');
    assert.equal(withPlus.phoneE164, '+14155552671');
  }

  const withDialCode = normalizeWhatsAppNumber('98765 43210', '+91');
  assert.equal(withDialCode.valid, true);
  if (withDialCode.valid) {
    assert.equal(withDialCode.waId, '919876543210');
    assert.equal(withDialCode.phoneE164, '+919876543210');
  }

  const invalid = normalizeWhatsAppNumber('abc-123');
  assert.equal(invalid.valid, false);

  const tooShort = normalizeWhatsAppNumber('+123');
  assert.equal(tooShort.valid, false);
});

test('isValidMetaPhoneNumberId enforces strictly numeric Meta IDs (blocks path injection)', () => {
  assert.equal(isValidMetaPhoneNumberId('123456789012345'), true);
  assert.equal(isValidMetaPhoneNumberId('../me/messages'), false);
  assert.equal(isValidMetaPhoneNumberId('1234'), false);
  assert.equal(isValidMetaPhoneNumberId('abc123456'), false);
});

test('formatTrackedWhatsAppMessage attaches [BriefReady #BR-<shortId>] idempotently', () => {
  const first = formatTrackedWhatsAppMessage(
    '1. Confirm launch deadline',
    'a1b2c3d4-9999-4444-8888-111122223333'
  );
  assert.equal(first.briefCode, 'BR-A1B2C3D4');
  assert.ok(first.body.startsWith('[BriefReady #BR-A1B2C3D4]'));

  const second = formatTrackedWhatsAppMessage(
    first.body,
    'a1b2c3d4-9999-4444-8888-111122223333'
  );
  assert.equal(second.body, first.body);
});

test('verifyMetaWebhookChallenge validates subscribe mode and timing-safe verify_token', () => {
  const ok = verifyMetaWebhookChallenge({
    mode: 'subscribe',
    verifyToken: 'my-secret-verify-token',
    challenge: '987654321',
    expectedVerifyToken: 'my-secret-verify-token',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.challenge, '987654321');
  }

  const badToken = verifyMetaWebhookChallenge({
    mode: 'subscribe',
    verifyToken: 'wrong-token',
    challenge: '987654321',
    expectedVerifyToken: 'my-secret-verify-token',
  });
  assert.equal(badToken.ok, false);

  const unconfigured = verifyMetaWebhookChallenge({
    mode: 'subscribe',
    verifyToken: 'anything',
    challenge: '987654321',
    expectedVerifyToken: '',
  });
  assert.equal(unconfigured.ok, false);
});

test('parseMetaWebhookPayload extracts real contacts[], messages[], and statuses[]', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '100200300',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              contacts: [
                {
                  profile: { name: 'Aarav Mehta' },
                  wa_id: '919876543210',
                },
              ],
              messages: [
                {
                  from: '919876543210',
                  id: 'wamid.HBgMOTE5ODc2NTQzMjEw',
                  timestamp: '1735000000',
                  text: { body: '[BriefReady #BR-A1B2C3D4] Deadline is March 30, budget $8,500.' },
                  type: 'text',
                },
              ],
              statuses: [
                {
                  id: 'wamid.outbound-1',
                  status: 'read',
                  timestamp: '1735000020',
                  recipient_id: '919876543210',
                },
              ],
            },
          },
        ],
      },
    ],
  };

  const parsed = parseMetaWebhookPayload(payload);
  assert.equal(parsed.contacts.length, 1);
  assert.equal(parsed.contacts[0].profileName, 'Aarav Mehta');
  assert.equal(parsed.contacts[0].phoneE164, '+919876543210');

  assert.equal(parsed.messages.length, 1);
  assert.equal(parsed.messages[0].metaMessageId, 'wamid.HBgMOTE5ODc2NTQzMjEw');
  assert.ok(parsed.messages[0].body.includes('March 30'));

  assert.equal(parsed.statuses.length, 1);
  assert.equal(parsed.statuses[0].status, 'read');
});

test('WhatsAppSyncStore starts completely empty (zero demo data) and deduplicates messages + advances statuses', () => {
  const store = new WhatsAppSyncStore(':memory:');
  assert.equal(store.listThreadsForUser('user-1').length, 0);

  const first = store.appendMessage({
    metaMessageId: 'wamid.dup-check',
    waId: '14155552671',
    phoneE164: '+14155552671',
    ownerUserId: 'user-1',
    direction: 'outbound',
    body: 'Please confirm launch date',
    status: 'sent',
  });
  assert.equal(first.created, true);

  const dup = store.appendMessage({
    metaMessageId: 'wamid.dup-check',
    waId: '14155552671',
    phoneE164: '+14155552671',
    ownerUserId: 'user-1',
    direction: 'outbound',
    body: 'Please confirm launch date',
    status: 'sent',
  });
  assert.equal(dup.created, false);

  const delivered = store.updateMessageDeliveryStatus({
    metaMessageId: 'wamid.dup-check',
    status: 'delivered',
  });
  assert.equal(delivered?.status, 'delivered');

  const read = store.updateMessageDeliveryStatus({
    metaMessageId: 'wamid.dup-check',
    status: 'read',
  });
  assert.equal(read?.status, 'read');

  // Out-of-order stale 'delivered' status must not regress 'read'
  const stale = store.updateMessageDeliveryStatus({
    metaMessageId: 'wamid.dup-check',
    status: 'delivered',
  });
  assert.equal(stale?.status, 'read');
});

test('isMetaOutside24hWindowError detects 131047 and builds wa.me fallback URL', () => {
  const errCheck = isMetaOutside24hWindowError({
    error: {
      message: 'Re-engagement message',
      code: 131047,
      error_data: { details: 'More than 24 hours have passed since the customer last replied.' },
    },
  });
  assert.equal(errCheck.isOutsideWindow, true);
  assert.equal(errCheck.errorCode, 131047);

  const fallback = buildWaMeFallbackUrl('14155552671', 'Hi! Quick scope check');
  assert.equal(fallback, 'https://wa.me/14155552671?text=Hi!%20Quick%20scope%20check');
});

test('WhatsAppCloudService dispatches to Graph API v25.0 and handles 131047 fallback cleanly', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    const headers = init?.headers as Record<string, string>;
    capturedAuth = headers.Authorization;
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ messages: [{ id: 'wamid.sent-25' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const service = new WhatsAppCloudService({
    store: new WhatsAppSyncStore(':memory:'),
    fetchImpl: mockFetch,
    env: {
      META_WA_ACCESS_TOKEN: 'test-token-123456',
      META_WA_PHONE_NUMBER_ID: '109876543210987',
      META_WA_VERIFY_TOKEN: 'verify-xyz',
    },
  });

  const sent = await service.sendClarificationText({
    userId: 'user-1',
    toPhone: '+14155552671',
    messageBody: 'Can you confirm the target launch date?',
    briefId: 'abcdef12-0000-0000-0000-000000000000',
  });

  assert.equal(sent.ok, true);
  assert.equal(
    capturedUrl,
    `https://graph.facebook.com/${META_GRAPH_API_VERSION}/109876543210987/messages`
  );
  assert.equal(capturedAuth, 'Bearer test-token-123456');
  assert.equal(capturedBody.messaging_product, 'whatsapp');
  assert.equal(capturedBody.recipient_type, 'individual');
  assert.equal(capturedBody.to, '14155552671');
  assert.equal(capturedBody.type, 'text');

  // Verify 131047 outside-24h-window error returns waMeFallbackUrl
  const service24h = new WhatsAppCloudService({
    store: new WhatsAppSyncStore(':memory:'),
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 131047,
            message: 'Re-engagement message',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch,
    env: {
      META_WA_ACCESS_TOKEN: 'test-token-123456',
      META_WA_PHONE_NUMBER_ID: '109876543210987',
    },
  });

  const failed = await service24h.sendClarificationText({
    userId: 'user-1',
    toPhone: '+14155552671',
    messageBody: 'Follow-up questions',
    briefId: 'abcdef12-0000-0000-0000-000000000000',
  });

  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.code, 'OUTSIDE_24H_WINDOW');
    assert.equal(failed.metaErrorCode, 131047);
    assert.ok(failed.waMeFallbackUrl?.startsWith('https://wa.me/14155552671?text='));
  }
});
