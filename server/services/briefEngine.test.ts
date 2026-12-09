import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStructuredVersionDiff,
  detectDeterministicVagueTerms,
  runDeterministicGuardrails,
  verifyQuoteInSources,
} from './briefEngine';
import { buildInitialSession } from '../../src/utils/briefLogic';
import type { AnalysisApiResponse, AuditItem } from '../../src/types/brief';

test('verifyQuoteInSources matches verbatim substrings across smart-quotes, whitespace, and client replies', () => {
  const original = 'We need a 5-page clinic site with “online booking”\nand a contact form.';
  const reply = 'Target launch is June 15 and hosting is on Vercel.';

  // Smart quotes and line-wrap normalization
  const matchOrig = verifyQuoteInSources('"online booking" and a contact form', original);
  assert.ok(matchOrig);
  assert.equal(matchOrig.source, 'original');
  assert.ok(original.includes(matchOrig.verbatimSlice));

  // Client reply attribution takes priority over original
  const matchReply = verifyQuoteInSources('Target launch is June 15', original, [reply]);
  assert.ok(matchReply);
  assert.equal(matchReply.source, 'reply');
  assert.equal(matchReply.verbatimSlice, 'Target launch is June 15');

  // Hallucinated quote returns null
  assert.equal(verifyQuoteInSources('Stripe subscription billing with 3 tiers', original, [reply]), null);
});

test('runDeterministicGuardrails auto-demotes hallucinated CONFIRMED/UNCLEAR items to MISSING [To be confirmed]', () => {
  const rawInput = 'Please build a booking portal for our dental clinic with appointment reminders.';

  const aiAuditItems: AuditItem[] = [
    {
      id: 'conf-1',
      category: 'Deliverables',
      requirement: 'Dental clinic booking portal with appointment reminders',
      status: 'CONFIRMED',
      verbatimQuote: 'booking portal for our dental clinic with appointment reminders',
    },
    {
      id: 'conf-hallucinated',
      category: 'Features',
      requirement: 'Multi-language Spanish & French translation support',
      status: 'CONFIRMED',
      verbatimQuote: 'Spanish and French languages included', // NOT in rawInput!
    },
    {
      id: 'unclear-hallucinated',
      category: 'Constraints',
      requirement: 'Enterprise HIPAA cloud cluster',
      status: 'UNCLEAR',
      verbatimQuote: 'enterprise HIPAA cluster', // NOT in rawInput!
      flaggedPhrase: 'enterprise',
    },
  ];

  const result = runDeterministicGuardrails({
    auditItems: aiAuditItems,
    checklist: [
      {
        label: 'Build dental clinic booking portal',
        isToBeConfirmed: false,
        sourceCategory: 'Deliverables',
      },
      {
        label: 'Multi-language Spanish & French translation support',
        isToBeConfirmed: false,
        sourceCategory: 'Features',
      },
    ],
    questions: [],
    originalText: rawInput,
  });

  // Real quote remains CONFIRMED
  const validItem = result.auditItems.find((i) => i.id === 'conf-1');
  assert.equal(validItem?.status, 'CONFIRMED');
  assert.equal(validItem?.verbatimQuote, 'booking portal for our dental clinic with appointment reminders');

  // Hallucinated items are strictly demoted to MISSING + flagged demotedUnverified
  const demotedConf = result.auditItems.find((i) => i.id === 'conf-hallucinated');
  assert.equal(demotedConf?.status, 'MISSING');
  assert.equal(demotedConf?.demotedUnverified, true);
  assert.equal(demotedConf?.verbatimQuote, undefined);
  assert.ok(demotedConf?.requirement.includes('[To be confirmed]'));

  const demotedUnclear = result.auditItems.find((i) => i.id === 'unclear-hallucinated');
  assert.equal(demotedUnclear?.status, 'MISSING');
  assert.equal(demotedUnclear?.demotedUnverified, true);

  assert.equal(result.report.verifiedQuoteCount, 1);
  assert.equal(result.report.demotedUnverifiedCount, 2);

  // Matching hallucinated deliverable in checklist is also downgraded to [To be confirmed]
  const demotedChecklist = result.checklist.find((c) => c.label.includes('Multi-language'));
  assert.equal(demotedChecklist?.isToBeConfirmed, true);
  assert.ok(demotedChecklist?.label.includes('[To be confirmed]'));

  // Demoted unverified items automatically receive a clarification question
  assert.ok(result.questions.some((q) => q.linkedAuditItemId === 'conf-hallucinated'));
});

test('detectDeterministicVagueTerms & guardrails catch ambiguous triggers missed by the LLM', () => {
  const rawInput =
    'We need a modern, user-friendly app like Airbnb built quickly and ASAP with standard features, etc.';

  const detected = detectDeterministicVagueTerms(rawInput);
  const labels = detected.map((d) => d.ruleId);

  assert.ok(labels.includes('modern'));
  assert.ok(labels.includes('user-friendly'));
  assert.ok(labels.includes('like-major-app'));
  assert.ok(labels.includes('quickly'));
  assert.ok(labels.includes('asap'));
  assert.ok(labels.includes('standard'));
  assert.ok(labels.includes('etc'));

  // Every extracted verbatimQuote must exist verbatim inside rawInput
  for (const hit of detected) {
    assert.ok(
      rawInput.includes(hit.verbatimQuote),
      `Expected verbatim quote "${hit.verbatimQuote}" to exist verbatim in rawInput`
    );
  }

  // Suppose the LLM only caught "modern" and missed "ASAP", "like Airbnb", "etc."
  const guarded = runDeterministicGuardrails({
    auditItems: [
      {
        id: 'unclear-1',
        category: 'Deliverables',
        requirement: 'Visual style "modern" is subjective',
        status: 'UNCLEAR',
        verbatimQuote: 'modern, user-friendly app',
        flaggedPhrase: 'modern',
        riskNote: 'Subjective visual style',
      },
    ],
    checklist: [],
    questions: [],
    originalText: rawInput,
  });

  // "modern" should NOT be duplicated, while missed terms ARE injected as UNCLEAR guardrail items
  const modernItems = guarded.auditItems.filter(
    (i) => i.flaggedPhrase?.toLowerCase() === 'modern'
  );
  assert.equal(modernItems.length, 1);

  const injectedAsap = guarded.auditItems.find((i) => i.id === 'guardrail-vague-asap');
  assert.ok(injectedAsap);
  assert.equal(injectedAsap?.status, 'UNCLEAR');
  assert.equal(injectedAsap?.detectedByGuardrail, true);
  assert.ok(rawInput.includes(injectedAsap?.verbatimQuote ?? ''));

  const injectedAirbnb = guarded.auditItems.find((i) => i.id === 'guardrail-vague-like-major-app');
  assert.ok(injectedAirbnb);
  assert.equal(injectedAirbnb?.flaggedPhrase?.toLowerCase(), 'like airbnb');
  assert.ok(guarded.report.injectedVagueTermsCount >= 5);
});

test('computeStructuredVersionDiff promotes reply-verified items and strips hallucinated evidence quotes', () => {
  const initialApi: AnalysisApiResponse = {
    isValidProjectRequest: true,
    projectTitle: 'Clinic Booking Portal',
    emailSubject: 'Clarifications — Clinic Booking Portal',
    auditItems: [
      {
        id: 'conf-1',
        category: 'Deliverables',
        requirement: 'Patient booking portal',
        status: 'CONFIRMED',
        verbatimQuote: 'patient booking portal',
      },
      {
        id: 'missing-deadline',
        category: 'Dates & Timeline',
        requirement: 'Target Deadline — To be confirmed',
        status: 'MISSING',
      },
      {
        id: 'missing-budget',
        category: 'Constraints',
        requirement: 'Budget Range — To be confirmed',
        status: 'MISSING',
      },
    ],
    briefSections: {
      projectOverview: 'Patient booking portal.',
      confirmedDeliverables: 'Patient booking portal.',
      timelineAndMilestones: '[To be confirmed]',
      responsibilities: '[To be confirmed]',
      constraintsAndTechnical: '[To be confirmed]',
      definitionOfDone: '[To be confirmed]',
    },
    checklist: [{ label: 'Patient booking portal', isToBeConfirmed: false, sourceCategory: 'Deliverables' }],
    questions: [
      {
        linkedAuditItemId: 'missing-deadline',
        priority: 'High',
        impactLabel: 'High: Timeline & Budget',
        category: 'Dates & Timeline',
        question: 'What is your target launch date?',
        reason: 'Needed for schedule',
      },
    ],
  };

  const v1Session = buildInitialSession(
    'We need a patient booking portal.',
    'We need a patient booking portal.',
    '',
    initialApi
  );

  const replyText = 'Our hard target launch date is July 20.';
  const nextAuditItems: AuditItem[] = [
    {
      id: 'conf-1',
      category: 'Deliverables',
      requirement: 'Patient booking portal',
      status: 'CONFIRMED',
      verbatimQuote: 'patient booking portal',
      quoteSource: 'original',
    },
    {
      id: 'missing-deadline',
      category: 'Dates & Timeline',
      requirement: 'Target launch date is July 20',
      status: 'CONFIRMED',
      verbatimQuote: 'hard target launch date is July 20',
      quoteSource: 'reply',
    },
    {
      id: 'missing-budget',
      category: 'Constraints',
      requirement: 'Budget Range — To be confirmed',
      status: 'MISSING',
    },
  ];

  const { verifiedResolvedChanges, structuredDiff } = computeStructuredVersionDiff({
    prevSession: v1Session,
    nextAuditItems,
    apiResolvedChanges: [
      {
        fieldOrCategory: 'Dates & Timeline',
        previousState: '[To be confirmed]',
        newState: 'Confirmed: July 20',
        evidenceQuote: 'hard target launch date is July 20',
      },
      {
        fieldOrCategory: 'Hosting',
        previousState: '[To be confirmed]',
        newState: 'Confirmed: AWS',
        evidenceQuote: 'deploy to AWS', // Hallucinated quote not in replyText!
      },
    ],
    latestReplyText: replyText,
    nextQuestionsCount: 1,
  });

  assert.equal(structuredDiff.fromVersion, 1);
  assert.equal(structuredDiff.toVersion, 2);
  assert.equal(verifiedResolvedChanges[0].evidenceQuote, 'hard target launch date is July 20');
  // Hallucinated evidence quote is stripped deterministically
  assert.equal(verifiedResolvedChanges[1].evidenceQuote, undefined);
  assert.equal(structuredDiff.stillMissing.length, 1);
  assert.equal(structuredDiff.stillMissing[0].id, 'missing-budget');
});
