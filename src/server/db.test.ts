import test from 'node:test';
import assert from 'node:assert/strict';
import { BriefReadyDatabase } from './db';
import { buildInitialSession } from '../utils/briefLogic';
import type { AnalysisApiResponse } from '../types/brief';

function makeSampleApiResponse(): AnalysisApiResponse {
  return {
    isValidProjectRequest: true,
    projectTitle: 'Studio Website Rebuild',
    emailSubject: 'Clarifications — Studio Website Rebuild',
    auditItems: [
      {
        id: 'a1',
        category: 'Deliverables',
        requirement: 'Home and Contact pages',
        status: 'CONFIRMED',
        verbatimQuote: 'Home and Contact pages',
      },
      {
        id: 'a2',
        category: 'Dates & Timeline',
        requirement: 'Launch date absent',
        status: 'MISSING',
      },
    ],
    briefSections: {
      projectOverview: 'Rebuild studio website.',
      confirmedDeliverables: 'Home and Contact pages.',
      timelineAndMilestones: '[To be confirmed]',
      responsibilities: '[To be confirmed]',
      constraintsAndTechnical: '[To be confirmed]',
      definitionOfDone: '[To be confirmed]',
    },
    checklist: [{ label: 'Home and Contact pages', isToBeConfirmed: false, sourceCategory: 'Deliverables' }],
    questions: [
      {
        priority: 'High',
        category: 'Dates & Timeline',
        question: 'What exact target launch date do you need?',
        reason: 'Missing deadline',
      },
    ],
  };
}

test('BriefReadyDatabase isolates briefs by user_id and matches inbound client WhatsApp/Email', () => {
  const db = new BriefReadyDatabase(':memory:');
  try {
    const userA = db.createVerifiedUser({
      fullName: 'Alex Rivera',
      email: 'alex@studio.dev',
      whatsappNumber: '+14155550101',
    });
    const userB = db.createVerifiedUser({
      fullName: 'Samira Khan',
      email: 'samira@agency.dev',
      whatsappNumber: '+919876543210',
    });

    assert.equal(userA.emailVerified, true);
    assert.equal(userA.whatsappVerified, true);
    assert.equal(db.findUserByIdentifier('ALEX@studio.dev')?.id, userA.id);
    assert.equal(db.findUserByIdentifier('whatsapp:+919876543210')?.id, userB.id);

    const session = buildInitialSession(
      'Need Home and Contact pages.',
      'Need Home and Contact pages.',
      '',
      makeSampleApiResponse()
    );
    session.clientName = 'Maya Patel';
    session.clientWhatsapp = '+14155559999';
    session.clientEmail = 'maya@clinic.org';

    const created = db.createBrief(userA.id, session);
    assert.ok(created.id);

    // User A sees the brief; User B cannot access or delete it
    assert.equal(db.getBriefForUser(created.id, userA.id)?.session.projectTitle, 'Studio Website Rebuild');
    assert.equal(db.getBriefForUser(created.id, userB.id), null);
    assert.equal(db.deleteBriefForUser(created.id, userB.id), false);

    // Inbound matching by WhatsApp and Email
    assert.equal(db.findActiveBriefByClientWhatsApp('whatsapp:+14155559999')?.id, created.id);
    assert.equal(db.findActiveBriefByClientEmail('MAYA@clinic.org')?.id, created.id);

    // Communication log & provider status update
    const msg = db.logCommunicationMessage({
      briefId: created.id,
      userId: userA.id,
      direction: 'outbound',
      channel: 'whatsapp',
      sender: 'whatsapp:+14155238886',
      recipient: '+14155559999',
      body: 'Could you confirm your launch date?',
      status: 'Queued',
      providerMessageId: 'SM1234567890',
    });
    assert.equal(msg.status, 'Queued');
    const delivered = db.updateMessageStatusByProviderId('SM1234567890', 'Delivered');
    assert.equal(delivered?.status, 'Delivered');
    assert.equal(db.listMessagesForBrief(created.id, userA.id).length, 1);

    // Inbox creation & conversion
    const inbox = db.createInboxMessage({
      channel: 'email',
      senderAddress: 'newclient@brand.io',
      senderName: 'New Client',
      subject: 'App quote request',
      body: 'We want to build an inventory dashboard.',
      providerMessageId: 'sg-msg-1',
    });
    assert.equal(db.hasInboxWithProviderId('sg-msg-1'), true);
    assert.equal(db.listInboxMessagesForUser(userA.id).length, 1);
    assert.equal(db.markInboxMessageConverted(inbox.id, userA.id, created.id), true);
  } finally {
    db.close();
  }
});

test('BriefReadyDatabase supports multiple Email-only accounts and matches briefs by tracking code or unconverted inbox email', () => {
  const db = new BriefReadyDatabase(':memory:');
  try {
    const emailUser1 = db.createVerifiedUser({
      fullName: 'Priya Nair',
      email: 'priya@studio.dev',
    });
    const emailUser2 = db.createVerifiedUser({
      fullName: 'Jordan Lee',
      email: 'jordan@studio.dev',
    });

    assert.equal(emailUser1.emailVerified, true);
    assert.equal(emailUser1.whatsappVerified, false);
    assert.equal(emailUser2.emailVerified, true);
    assert.equal(emailUser2.whatsappVerified, false);

    const session = buildInitialSession(
      'Need Home and Contact pages.',
      'Need Home and Contact pages.',
      '',
      makeSampleApiResponse()
    );
    session.clientName = 'Elena Vance';
    session.clientEmail = 'elena@vance.co';

    const created = db.createBrief(emailUser1.id, session);
    const trackingCode = `BR-${created.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8)}`;

    // Match by structured tracking code
    assert.equal(db.findBriefByTrackingCode(trackingCode)?.id, created.id);
    assert.equal(db.findBriefByTrackingCode(trackingCode.toLowerCase())?.id, created.id);

    // Unconverted inbound emails matching either client email or tracking token
    const replyByEmail = db.createInboxMessage({
      channel: 'email',
      senderAddress: 'elena@vance.co',
      senderName: 'Elena Vance',
      subject: 'Re: Clarifications',
      body: 'Target launch date is May 15.',
      providerMessageId: 'sg-reply-1',
    });
    const replyByCode = db.createInboxMessage({
      channel: 'email',
      senderAddress: 'assistant@vance.co',
      senderName: 'Office Assistant',
      subject: `Re: Project Clarifications [BriefReady #${trackingCode}]`,
      body: 'Budget approved at $12,000.',
      providerMessageId: 'sg-reply-2',
    });
    const unrelated = db.createInboxMessage({
      channel: 'email',
      senderAddress: 'other@unrelated.org',
      senderName: 'Other Sender',
      subject: 'Hello',
      body: 'Unrelated message.',
      providerMessageId: 'sg-other-1',
    });

    const matched = db.findUnconvertedInboxEmailsForBrief({
      userId: emailUser1.id,
      clientEmail: 'elena@vance.co',
      briefCode: trackingCode,
    });
    assert.deepEqual(
      matched.map((m) => m.id),
      [replyByEmail.id, replyByCode.id]
    );
    assert.ok(!matched.some((m) => m.id === unrelated.id));

    // Verify brief_versions automatically stored v1 on createBrief and stores v2 with diff log
    const v1History = db.listBriefVersions(created.id, emailUser1.id);
    assert.equal(v1History.length, 1);
    assert.equal(v1History[0].version, 1);

    const v2Session = { ...created.session, version: 2 };
    db.updateBriefForUser(created.id, emailUser1.id, v2Session);
    db.recordBriefVersion({
      briefId: created.id,
      userId: emailUser1.id,
      version: 2,
      replyText: 'Target launch date is May 15.',
      diff: [
        {
          id: 'diff-1',
          fieldOrCategory: 'Dates & Timeline',
          previousState: '[To be confirmed]',
          newState: 'Confirmed: May 15',
          evidenceQuote: 'Target launch date is May 15.',
        },
      ],
      session: v2Session,
    });

    const versions = db.listBriefVersions(created.id, emailUser1.id);
    assert.equal(versions.length, 2);
    assert.equal(versions[0].version, 2);
    assert.equal(versions[0].diff[0].evidenceQuote, 'Target launch date is May 15.');
    assert.equal(versions[1].version, 1);
    // Other users cannot read emailUser1's brief_versions
    assert.equal(db.listBriefVersions(created.id, emailUser2.id).length, 0);
  } finally {
    db.close();
  }
});

test('BriefReadyDatabase persists and reloads state atomically via JSON file on disk', async () => {
  const os = await import('os');
  const fs = await import('fs/promises');
  const path = await import('path');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'briefready-db-test-'));
  const jsonPath = path.join(tmpDir, 'briefready.json');

  try {
    const db1 = new BriefReadyDatabase(jsonPath);
    const user = db1.createVerifiedUser({
      fullName: 'Persisted User',
      email: 'persist@studio.dev',
    });
    const session = buildInitialSession(
      'Need Home and Contact pages.',
      'Need Home and Contact pages.',
      '',
      makeSampleApiResponse()
    );
    const brief = db1.createBrief(user.id, session);
    await db1.flush();
    db1.close();

    // Reload from disk in a fresh instance
    const db2 = new BriefReadyDatabase(jsonPath);
    assert.equal(db2.findUserByEmail('persist@studio.dev')?.id, user.id);
    assert.equal(db2.getBriefForUser(brief.id, user.id)?.session.projectTitle, 'Studio Website Rebuild');
    db2.close();
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

