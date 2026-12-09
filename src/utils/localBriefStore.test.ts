import assert from 'node:assert/strict';
import test from 'node:test';
import type { AnalysisApiResponse } from '../types/brief.ts';
import { buildInitialSession } from './briefLogic.ts';
import {
  buildMailtoHref,
  deleteLocalBrief,
  getLocalBriefById,
  listLocalBriefSummaries,
  loadLocalBriefs,
  saveLocalBrief,
  type StorageLike,
} from './localBriefStore.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

function makeTestAnalysis(): AnalysisApiResponse {
  return {
    isValidProjectRequest: true,
    projectTitle: 'Clinic Booking Redesign',
    emailSubject: 'Clarifications — Clinic Booking Redesign',
    auditItems: [
      {
        id: 'c1',
        category: 'Deliverables',
        requirement: 'Home, Services, and Booking pages',
        status: 'CONFIRMED',
        verbatimQuote: 'Home, Services, and Booking pages',
      },
      {
        id: 'm1',
        category: 'Dates & Timeline',
        requirement: 'Exact launch date missing',
        status: 'MISSING',
      },
    ],
    briefSections: {
      projectOverview: 'Redesign clinic booking website.',
      confirmedDeliverables: 'Home, Services, and Booking pages.',
      timelineAndMilestones: '[To be confirmed]',
      responsibilities: '[To be confirmed]',
      constraintsAndTechnical: '[To be confirmed]',
      definitionOfDone: '[To be confirmed]',
    },
    checklist: [
      { label: 'Home, Services, and Booking pages', isToBeConfirmed: false, sourceCategory: 'Deliverables' },
    ],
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

test('localBriefStore launches completely empty with zero demo data and persists real user briefs', () => {
  const storage = createMemoryStorage();

  // Strictly empty on initial load (zero demo briefs)
  assert.equal(loadLocalBriefs(storage).length, 0);
  assert.equal(listLocalBriefSummaries(storage).length, 0);

  const session = buildInitialSession(
    'We need Home, Services, and Booking pages.',
    'We need Home, Services, and Booking pages.',
    '',
    makeTestAnalysis()
  );

  const saved = saveLocalBrief(session, storage);
  assert.ok(saved.id?.startsWith('local-'));
  assert.equal(loadLocalBriefs(storage).length, 1);
  assert.equal(getLocalBriefById(saved.id!, storage)?.projectTitle, 'Clinic Booking Redesign');

  // Updating preserves ID and reflects v2 changes
  const updated = saveLocalBrief({ ...saved, version: 2, clientEmail: 'client@clinic.org' }, storage);
  assert.equal(updated.id, saved.id);
  const summaries = listLocalBriefSummaries(storage);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].version, 2);
  assert.equal(summaries[0].clientEmail, 'client@clinic.org');

  // Deleting removes cleanly
  assert.equal(deleteLocalBrief(saved.id!, storage), true);
  assert.equal(loadLocalBriefs(storage).length, 0);
});

test('buildMailtoHref produces clean RFC-encoded pre-filled client email link', () => {
  const href = buildMailtoHref({
    toEmail: 'maya@clinic.org',
    subject: 'Clarifications [BriefReady #BR-1234ABCD]',
    body: 'Hi Maya,\n\n1. What is your target launch date?',
  });

  assert.ok(href.startsWith('mailto:maya@clinic.org?subject='));
  assert.ok(href.includes(encodeURIComponent('Clarifications [BriefReady #BR-1234ABCD]')));
  assert.ok(href.includes(encodeURIComponent('1. What is your target launch date?')));
});
