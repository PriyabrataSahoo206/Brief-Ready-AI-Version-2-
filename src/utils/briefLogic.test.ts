import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInitialSession,
  composeClientMessage,
  computeReadinessScore,
  findQuoteRange,
  generateBriefMarkdown,
  generateChecklistText,
  mergeReanalysisResult,
  preprocessClientText,
  validateClientInput,
  verifyVerbatimQuotes,
} from './briefLogic';
import type { AnalysisApiResponse, AuditItem, ClientQuestion, ReanalysisApiResponse } from '../types/brief';

test('preprocessClientText strips RFC email signatures and confidentiality footers verbatim', () => {
  const raw =
    'Hi team,\nWe need a 3-page website for our clinic with appointment booking.\n\n-- \nJane Doe\nOperations Manager\nCONFIDENTIALITY NOTICE: This email is privileged.';
  const result = preprocessClientText(raw);
  assert.equal(result.hadFooterStripped, true);
  assert.equal(
    result.cleanedText,
    'Hi team,\nWe need a 3-page website for our clinic with appointment booking.'
  );
  assert.ok(result.strippedFooter.includes('Jane Doe'));
});

test('preprocessClientText strips mobile client footers like Sent from my iPhone', () => {
  const raw = 'Need a new Shopify product page redesign by next Friday.\n\nSent from my iPhone';
  const result = preprocessClientText(raw);
  assert.equal(result.hadFooterStripped, true);
  assert.equal(result.cleanedText, 'Need a new Shopify product page redesign by next Friday.');
});

test('validateClientInput rejects empty, too-short, and gibberish text while accepting real requests', () => {
  assert.equal(validateClientInput('').valid, false);
  assert.equal(validateClientInput('   ').valid, false);
  assert.equal(validateClientInput('hi there').valid, false);
  assert.equal(validateClientInput('xkjqwzptv mnbvcxz lkjhgfdsa qwrtypsdfghjkl').valid, false);
  assert.equal(validateClientInput('aaaaaaaaaaaaaaaaaaaa bbbbbbbbbb cccccccccc dddddddddd').valid, false);
  assert.equal(
    validateClientInput('We need a landing page with a signup form and Stripe checkout by May 10.').valid,
    true
  );
});

test('computeReadinessScore calculates weighted score and exact risk banners', () => {
  // 0 confirmed, 1 unclear, 4 missing -> 0.3 / 5 = 6% -> High Scope Risk
  const lowItems: AuditItem[] = [
    { id: '1', category: 'Features', requirement: 'Modern UI', status: 'UNCLEAR' },
    { id: '2', category: 'Dates & Timeline', requirement: 'Deadline', status: 'MISSING' },
    { id: '3', category: 'Constraints', requirement: 'Budget', status: 'MISSING' },
    { id: '4', category: 'Constraints', requirement: 'Hosting', status: 'MISSING' },
    { id: '5', category: 'Definition of Done', requirement: 'Acceptance', status: 'MISSING' },
  ];
  const low = computeReadinessScore(lowItems);
  assert.equal(low.score, 6);
  assert.equal(low.riskTier, 'high');
  assert.equal(
    low.bannerMessage,
    'High Scope Risk — Do Not Quote Fixed Price Until Missing Decisions Are Clarified'
  );

  // 2 confirmed, 1 unclear, 1 missing -> 2.3 / 4 = 58% -> Partial Clarity
  const midItems: AuditItem[] = [
    { id: '1', category: 'Deliverables', requirement: '3 pages', status: 'CONFIRMED' },
    { id: '2', category: 'Features', requirement: 'Contact form', status: 'CONFIRMED' },
    { id: '3', category: 'Dates & Timeline', requirement: 'ASAP', status: 'UNCLEAR' },
    { id: '4', category: 'Constraints', requirement: 'Budget', status: 'MISSING' },
  ];
  const mid = computeReadinessScore(midItems);
  assert.equal(mid.score, 58);
  assert.equal(mid.riskTier, 'partial');
  assert.equal(mid.bannerMessage, 'Partial Clarity — Resolve Open Client Questions Before Kickoff');

  // 4 confirmed, 0 unclear, 1 missing -> 4.0 / 5 = 80% -> High Clarity
  const highItems: AuditItem[] = [
    { id: '1', category: 'Deliverables', requirement: 'Home', status: 'CONFIRMED' },
    { id: '2', category: 'Deliverables', requirement: 'Pricing', status: 'CONFIRMED' },
    { id: '3', category: 'Dates & Timeline', requirement: 'May 15', status: 'CONFIRMED' },
    { id: '4', category: 'Constraints', requirement: '$4,000 budget', status: 'CONFIRMED' },
    { id: '5', category: 'Definition of Done', requirement: 'Sign-off', status: 'MISSING' },
  ];
  const high = computeReadinessScore(highItems);
  assert.equal(high.score, 80);
  assert.equal(high.riskTier, 'ready');
  assert.equal(high.bannerMessage, 'High Clarity — Ready for Scope Sign-Off');
});

test('findQuoteRange matches exact substring and line-wrapped substring accurately', () => {
  const source = 'We want a clean\nlanding page with a contact form by May 20.';
  const exact = findQuoteRange(source, 'contact form by May 20');
  assert.ok(exact);
  assert.equal(source.slice(exact.start, exact.end), 'contact form by May 20');

  const wrapped = findQuoteRange(source, 'clean landing page');
  assert.ok(wrapped);
  assert.equal(source.slice(wrapped.start, wrapped.end), 'clean\nlanding page');

  assert.equal(findQuoteRange(source, 'fabricated quote not present'), null);
});

test('verifyVerbatimQuotes tags reply quotes vs original quotes accurately', () => {
  const orig = 'We need a web app ASAP.';
  const reply = 'Our firm launch date is July 15 and budget is $6,000.';
  const verified = verifyVerbatimQuotes(
    [
      { id: 'a1', category: 'Deliverables', requirement: 'Web app', status: 'CONFIRMED', verbatimQuote: 'a web app' },
      { id: 'a2', category: 'Dates & Timeline', requirement: 'July 15', status: 'CONFIRMED', verbatimQuote: 'firm launch date is July 15' },
    ],
    orig,
    reply
  );
  assert.equal(verified[0].quoteSource, 'original');
  assert.equal(verified[1].quoteSource, 'reply');
});

test('composeClientMessage formats Chat and Formal Email cleanly and respects selection', () => {
  const questions: ClientQuestion[] = [
    {
      id: 'q1',
      priority: 'Low',
      category: 'Constraints',
      question: 'Do you already have a domain registered?',
      reason: 'Hosting missing',
      selected: true,
    },
    {
      id: 'q2',
      priority: 'High',
      category: 'Dates & Timeline',
      question: 'What exact target launch date are you aiming for?',
      reason: 'ASAP is vague',
      selected: true,
    },
    {
      id: 'q3',
      priority: 'Medium',
      category: 'Responsibilities',
      question: 'Excluded question',
      reason: 'Unselected',
      selected: false,
    },
  ];

  const chat = composeClientMessage(questions, 'chat', 'Quick questions', 'Clinic Site');
  assert.ok(chat.includes('• [Priority] What exact target launch date are you aiming for?'));
  assert.ok(chat.includes('• Do you already have a domain registered?'));
  assert.ok(!chat.includes('Excluded question'));

  const email = composeClientMessage(questions, 'email', 'Scope clarifications — Clinic Site', 'Clinic Site');
  assert.ok(email.startsWith('Subject: Scope clarifications — Clinic Site'));
  assert.ok(email.includes('1. What exact target launch date are you aiming for?'));
  assert.ok(email.includes('2. Do you already have a domain registered?'));
  assert.ok(!email.includes('Excluded question'));
});

test('mergeReanalysisResult promotes newly confirmed fields while preserving user manual edits', () => {
  const orig = 'We need a 2-page site with booking soon.';
  const initialApi: AnalysisApiResponse = {
    isValidProjectRequest: true,
    projectTitle: 'Booking Site',
    emailSubject: 'Clarifications — Booking Site',
    auditItems: [
      { id: 'a1', category: 'Deliverables', requirement: '2-page site', status: 'CONFIRMED', verbatimQuote: '2-page site' },
      { id: 'a2', category: 'Dates & Timeline', requirement: 'Launch soon', status: 'UNCLEAR', verbatimQuote: 'soon', flaggedPhrase: 'soon', riskNote: 'No calendar date' },
    ],
    briefSections: {
      projectOverview: 'Build a 2-page site with booking.',
      confirmedDeliverables: '2-page site with booking.',
      timelineAndMilestones: '[To be confirmed]',
      responsibilities: '[To be confirmed]',
      constraintsAndTechnical: '[To be confirmed]',
      definitionOfDone: '[To be confirmed]',
    },
    checklist: [
      { label: '2-page site', isToBeConfirmed: false, sourceCategory: 'Deliverables' },
      { label: 'Confirm target launch date [To be confirmed]', isToBeConfirmed: true, sourceCategory: 'Dates & Timeline' },
    ],
    questions: [
      { priority: 'High', category: 'Dates & Timeline', question: 'What exact date do you want to launch?', reason: 'Vague timeline' },
    ],
  };

  let session = buildInitialSession(orig, orig, '', initialApi);
  // User manually edits Project Overview
  session = {
    ...session,
    briefSections: {
      ...session.briefSections,
      projectOverview: {
        ...session.briefSections.projectOverview,
        content: 'My custom manually edited overview.',
        editedByUser: true,
      },
    },
  };

  const reply = 'We need to launch on June 10, 2026.';
  const reApi: ReanalysisApiResponse = {
    isValidReply: true,
    projectTitle: 'Booking Site',
    emailSubject: 'Remaining clarifications — Booking Site',
    auditItems: [
      { id: 'a1', category: 'Deliverables', requirement: '2-page site', status: 'CONFIRMED', verbatimQuote: '2-page site' },
      { id: 'a2', category: 'Dates & Timeline', requirement: 'Launch on June 10, 2026', status: 'CONFIRMED', verbatimQuote: 'launch on June 10, 2026' },
    ],
    briefSections: {
      projectOverview: 'AI rewritten overview that should NOT overwrite user edit.',
      confirmedDeliverables: '2-page site with booking.',
      timelineAndMilestones: 'Target launch date: June 10, 2026.',
      responsibilities: '[To be confirmed]',
      constraintsAndTechnical: '[To be confirmed]',
      definitionOfDone: '[To be confirmed]',
    },
    checklist: [
      { label: '2-page site', isToBeConfirmed: false, sourceCategory: 'Deliverables' },
    ],
    questions: [],
    resolvedChanges: [
      {
        fieldOrCategory: 'Timeline & Milestones',
        previousState: '[To be confirmed] ("soon")',
        newState: 'Confirmed: June 10, 2026',
        evidenceQuote: 'launch on June 10, 2026',
      },
    ],
  };

  const updated = mergeReanalysisResult(session, reply, reply, '', reApi);
  assert.equal(updated.version, 2);
  // Manual edit preserved!
  assert.equal(updated.briefSections.projectOverview.content, 'My custom manually edited overview.');
  assert.equal(updated.briefSections.projectOverview.editedByUser, true);
  // Unedited [To be confirmed] field automatically promoted!
  assert.equal(updated.briefSections.timelineAndMilestones.content, 'Target launch date: June 10, 2026.');
  assert.equal(updated.auditItems[1].quoteSource, 'reply');
  assert.equal(updated.versionHistory.length, 1);
  assert.equal(updated.versionHistory[0].fromVersion, 1);
  assert.equal(updated.versionHistory[0].toVersion, 2);

  const md = generateBriefMarkdown(updated);
  assert.ok(md.includes('# Booking Site — Project Brief (v2)'));
  assert.ok(md.includes('Target launch date: June 10, 2026.'));

  const chkText = generateChecklistText(updated.checklist);
  assert.ok(chkText.includes('- [ ] 2-page site'));
});

test('client-side briefEngine guardrails track hallucinationsBlocked and canonical P1-P4 priorities', async () => {
  const { runDeterministicGuardrails, detectDeterministicVagueTerms } = await import(
    '../services/briefEngine'
  );
  const { normalizeQuestionImpactLabel } = await import('./briefLogic');

  const raw = 'We need a clean, modern booking site quickly and affordable for our salon.';
  const vague = detectDeterministicVagueTerms(raw);
  const ids = vague.map((v) => v.ruleId);
  assert.ok(ids.includes('clean'));
  assert.ok(ids.includes('modern'));
  assert.ok(ids.includes('quickly'));
  assert.ok(ids.includes('affordable'));

  const guarded = runDeterministicGuardrails({
    auditItems: [
      {
        id: 'real-1',
        category: 'Deliverables',
        requirement: 'Salon booking site',
        status: 'CONFIRMED',
        verbatimQuote: 'booking site',
      },
      {
        id: 'fake-1',
        category: 'Features',
        requirement: 'Salesforce Enterprise CRM sync',
        status: 'CONFIRMED',
        verbatimQuote: 'Salesforce CRM sync included',
      },
    ],
    checklist: [],
    questions: [
      {
        priority: 'High',
        impactLabel: 'High: Scope & Deliverables',
        category: 'Deliverables',
        question: 'Which exact pages are included?',
        reason: 'Scope boundary',
      },
      {
        priority: 'High',
        impactLabel: 'High: Timeline & Budget',
        category: 'Dates & Timeline',
        question: 'What exact launch date and budget range apply?',
        reason: 'Timeline and budget',
      },
    ],
    originalText: raw,
  });

  assert.equal(guarded.report.verifiedQuoteCount, 1);
  assert.equal(guarded.report.demotedUnverifiedCount, 1);
  assert.equal(guarded.report.hallucinationsBlocked, 1);

  assert.equal(
    normalizeQuestionImpactLabel({
      priority: 'High',
      impactLabel: 'High: Scope & Deliverables',
      category: 'Deliverables',
    }),
    '1. Scope & Deliverables'
  );
  assert.equal(
    normalizeQuestionImpactLabel({
      priority: 'High',
      impactLabel: 'High: Timeline & Budget',
      category: 'Dates & Timeline',
    }),
    '2. Timeline & Deadline'
  );
  assert.equal(
    normalizeQuestionImpactLabel({
      priority: 'High',
      impactLabel: 'High: Timeline & Budget',
      category: 'Constraints',
    }),
    '3. Budget & Constraints'
  );
  assert.equal(
    normalizeQuestionImpactLabel({
      priority: 'Medium',
      impactLabel: 'Medium: Content & Ownership',
      category: 'Responsibilities',
    }),
    '4. Content & Ownership'
  );
});

test('findVagueHighlightSpans detects non-overlapping vague phrases directly inside original text', async () => {
  const { findVagueHighlightSpans } = await import('./briefLogic');
  const source = 'We want a modern, clean dental website built ASAP with standard features, etc.';
  const spans = findVagueHighlightSpans(source, [
    {
      id: 'u1',
      category: 'Dates & Timeline',
      requirement: 'Launch ASAP',
      status: 'UNCLEAR',
      verbatimQuote: 'built ASAP',
      flaggedPhrase: 'ASAP',
      riskNote: 'Calendar launch date is missing.',
    },
  ]);

  const phrases = spans.map((s) => s.phrase.toLowerCase());
  assert.ok(phrases.includes('modern'));
  assert.ok(phrases.includes('clean'));
  assert.ok(phrases.includes('asap'));
  assert.ok(phrases.includes('standard'));
  assert.ok(phrases.includes('etc.'));

  // Spans must be strictly sorted and non-overlapping
  for (let i = 1; i < spans.length; i += 1) {
    assert.ok(spans[i].start >= spans[i - 1].end);
  }
});

