import type {
  AnalysisApiResponse,
  AuditCategory,
  AuditItem,
  BriefSessionState,
  ChangeAuditEntry,
  GuardrailReport,
  QuestionImpactLabel,
  QuestionPriority,
  ReanalysisApiResponse,
  StructuredVersionDiff,
} from '../types/brief.ts';
import { findQuoteRange } from './briefLogic.ts';

export interface VagueTermRule {
  id: string;
  label: string;
  pattern: RegExp;
  category: AuditCategory;
  riskNote: string;
  question: string;
  impactLabel: QuestionImpactLabel;
  priority: QuestionPriority;
}

export const VAGUE_TERM_RULES: VagueTermRule[] = [
  {
    id: 'modern',
    label: 'modern',
    pattern: /\bmodern\b/gi,
    category: 'Deliverables',
    riskNote:
      'Subjective visual style ("modern") varies widely in effort without concrete reference sites or brand guidelines.',
    question:
      'Could you share 2–3 reference sites or brand guidelines that define the visual direction you have in mind?',
    impactLabel: '4. Content & Ownership',
    priority: 'Medium',
  },
  {
    id: 'clean',
    label: 'clean',
    pattern: /\bclean\b/gi,
    category: 'Deliverables',
    riskNote:
      'Subjective layout term ("clean") does not specify component density, visual hierarchy, or design system expectations.',
    question:
      'What visual references or existing brand assets define the "clean" look you want for this project?',
    impactLabel: '4. Content & Ownership',
    priority: 'Medium',
  },
  {
    id: 'simple',
    label: 'simple',
    pattern: /\bsimple\b/gi,
    category: 'Features',
    riskNote:
      'Subjective complexity term ("simple") hides concrete feature counts, edge cases, and admin/workflow states.',
    question:
      'What exact user actions and screens are included in a "simple" first version, and what can stay out of scope?',
    impactLabel: '1. Scope & Deliverables',
    priority: 'High',
  },
  {
    id: 'fast',
    label: 'fast',
    pattern: /\bfast\b/gi,
    category: 'Constraints',
    riskNote:
      'Unquantified performance or turnaround phrase ("fast") could mean page-speed SLA or an accelerated delivery schedule.',
    question:
      'When you mention "fast", are you referring to a specific delivery date, performance target (e.g., load time), or both?',
    impactLabel: '2. Timeline & Deadline',
    priority: 'High',
  },
  {
    id: 'quickly',
    label: 'quickly',
    pattern: /\bquickly\b/gi,
    category: 'Dates & Timeline',
    riskNote:
      'Unquantified urgency ("quickly") cannot be scheduled or priced for rush fees without an exact target calendar date.',
    question: 'What exact target launch date or milestone deadline do you need for this project?',
    impactLabel: '2. Timeline & Deadline',
    priority: 'High',
  },
  {
    id: 'asap',
    label: 'ASAP',
    pattern: /\bASAP\b|\bas soon as possible\b/gi,
    category: 'Dates & Timeline',
    riskNote:
      'Unquantified urgency ("ASAP") creates immediate scheduling and rush-pricing risk without a concrete calendar deadline.',
    question:
      'What exact calendar launch date are you targeting, and is there an external event driving that deadline?',
    impactLabel: '2. Timeline & Deadline',
    priority: 'High',
  },
  {
    id: 'soon',
    label: 'soon',
    pattern: /\bsoon\b/gi,
    category: 'Dates & Timeline',
    riskNote:
      'Relative timeframe ("soon") is ambiguous and prevents locking sprint milestones or resource allocation.',
    question: 'What exact launch date or target week defines "soon" for your team?',
    impactLabel: '2. Timeline & Deadline',
    priority: 'High',
  },
  {
    id: 'user-friendly',
    label: 'user-friendly',
    pattern: /\buser[\s-]friendly\b/gi,
    category: 'Definition of Done',
    riskNote:
      'Subjective usability phrase ("user-friendly") lacks measurable acceptance criteria, target user personas, or accessibility level.',
    question:
      'Who are the primary users, and what key tasks must they complete effortlessly for you to approve sign-off?',
    impactLabel: '1. Scope & Deliverables',
    priority: 'High',
  },
  {
    id: 'responsive',
    label: 'responsive',
    pattern: /\bresponsive\b/gi,
    category: 'Constraints',
    riskNote:
      'Broad compatibility term ("responsive") needs confirmation on exact supported breakpoints, devices, and browsers.',
    question:
      'Which specific devices and browsers (mobile, tablet, desktop) are mandatory for testing and sign-off?',
    impactLabel: '3. Budget & Constraints',
    priority: 'Medium',
  },
  {
    id: 'affordable',
    label: 'affordable',
    pattern: /\baffordable\b|\bbudget[\s-]friendly\b|\bnot too expensive\b/gi,
    category: 'Constraints',
    riskNote:
      'Subjective budget wording ("affordable") does not define a numeric budget ceiling or phase-1 scope trade-offs.',
    question:
      'What target budget range have you allocated so we can tailor the deliverables accurately?',
    impactLabel: '3. Budget & Constraints',
    priority: 'High',
  },
  {
    id: 'standard',
    label: 'standard',
    pattern: /\bstandard\b/gi,
    category: 'Features',
    riskNote:
      'Implicit scope phrase ("standard") assumes unstated features or pages that differ across clients and projects.',
    question: 'Which exact pages, features, or workflows do you expect included under "standard"?',
    impactLabel: '1. Scope & Deliverables',
    priority: 'High',
  },
  {
    id: 'scalable',
    label: 'scalable',
    pattern: /\bscalable\b/gi,
    category: 'Constraints',
    riskNote:
      'Unquantified architecture term ("scalable") lacks concrete traffic, concurrent user, or data volume projections.',
    question:
      'What expected user volume or growth target over the next 12 months should the architecture support?',
    impactLabel: '3. Budget & Constraints',
    priority: 'High',
  },
  {
    id: 'secure',
    label: 'secure',
    pattern: /\bsecure\b/gi,
    category: 'Constraints',
    riskNote:
      'Unqualified security expectation ("secure") does not specify authentication, compliance standards (e.g., GDPR, HIPAA, SOC 2), or audit controls.',
    question:
      'What specific authentication methods, data protection standards, or compliance requirements define "secure" for this project?',
    impactLabel: '3. Budget & Constraints',
    priority: 'High',
  },
  {
    id: 'like-major-app',
    label: 'like Uber/Airbnb',
    pattern:
      /\blike\s+(?:Uber|Airbnb|Amazon|Netflix|Stripe|Notion|Shopify|Spotify|Instagram|WhatsApp|Slack|Trello|Figma|LinkedIn|DoorDash|Fiverr|Upwork)\b/gi,
    category: 'Features',
    riskNote:
      'Brand-comparison shorthand ("like Uber/Airbnb") implies massive multi-year platform scope unless narrowed to 2–3 concrete MVP workflows.',
    question:
      'Which specific 2–3 user workflows from that reference product are essential for version 1, and what is out of scope?',
    impactLabel: '1. Scope & Deliverables',
    priority: 'High',
  },
  {
    id: 'etc',
    label: 'etc.',
    pattern: /\betc\.?(?=\s|$|[,;)\]])/gi,
    category: 'Deliverables',
    riskNote:
      'Open-ended list marker ("etc.") leaves deliverables unbounded and creates scope-creep disputes later.',
    question:
      'Could you list every remaining item implied by "etc." so we can lock a complete deliverables checklist?',
    impactLabel: '1. Scope & Deliverables',
    priority: 'High',
  },
];

export interface DetectedVagueMatch {
  ruleId: string;
  flaggedPhrase: string;
  verbatimQuote: string;
  category: AuditCategory;
  riskNote: string;
  question: string;
  impactLabel: QuestionImpactLabel;
  priority: QuestionPriority;
}

export function normalizeForQuoteVerification(text: string): string {
  return (text || '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractVerbatimClause(rawText: string, matchStart: number, matchEnd: number): string {
  const maxBefore = 60;
  const maxAfter = 70;

  let start = matchStart;
  while (start > 0 && matchStart - start < maxBefore) {
    const ch = rawText[start - 1];
    if (ch === '\n' || ch === '.' || ch === '!' || ch === '?') {
      break;
    }
    start -= 1;
  }

  let end = matchEnd;
  while (end < rawText.length && end - matchEnd < maxAfter) {
    const ch = rawText[end];
    if (ch === '\n') {
      break;
    }
    end += 1;
    if (ch === '.' || ch === '!' || ch === '?') {
      break;
    }
  }

  const slice = rawText.slice(start, end).trim();
  return slice.length >= matchEnd - matchStart ? slice : rawText.slice(matchStart, matchEnd);
}

export function detectDeterministicVagueTerms(rawText: string): DetectedVagueMatch[] {
  if (!rawText || !rawText.trim()) return [];
  const matches: DetectedVagueMatch[] = [];
  const seenRuleIds = new Set<string>();

  for (const rule of VAGUE_TERM_RULES) {
    rule.pattern.lastIndex = 0;
    const hit = rule.pattern.exec(rawText);
    if (!hit || hit.index === undefined) continue;
    if (seenRuleIds.has(rule.id)) continue;
    seenRuleIds.add(rule.id);

    const exactPhrase = hit[0];
    const verbatimQuote = extractVerbatimClause(rawText, hit.index, hit.index + exactPhrase.length);

    matches.push({
      ruleId: rule.id,
      flaggedPhrase: exactPhrase,
      verbatimQuote,
      category: rule.category,
      riskNote: rule.riskNote,
      question: rule.question,
      impactLabel: rule.impactLabel,
      priority: rule.priority,
    });
  }

  return matches;
}

export function verifyQuoteInSources(
  quote: string | undefined,
  originalText: string,
  replyTexts: string[] = []
): { verbatimSlice: string; source: 'original' | 'reply' } | null {
  if (!quote || !quote.trim()) return null;

  for (let i = replyTexts.length - 1; i >= 0; i -= 1) {
    const replyText = replyTexts[i];
    if (!replyText) continue;
    const match = findQuoteRange(replyText, quote);
    if (match) {
      return {
        verbatimSlice: replyText.slice(match.start, match.end),
        source: 'reply',
      };
    }
  }

  const origMatch = findQuoteRange(originalText, quote);
  if (origMatch) {
    return {
      verbatimSlice: originalText.slice(origMatch.start, origMatch.end),
      source: 'original',
    };
  }

  return null;
}

export function mapImpactLabelToPriority(
  impactLabel: QuestionImpactLabel | undefined,
  fallback: QuestionPriority
): QuestionPriority {
  if (!impactLabel) return fallback;
  if (
    impactLabel.startsWith('1.') ||
    impactLabel.startsWith('2.') ||
    impactLabel.startsWith('P1') ||
    impactLabel.startsWith('P2') ||
    impactLabel.startsWith('High')
  ) {
    return 'High';
  }
  if (
    impactLabel.startsWith('3.') ||
    impactLabel.startsWith('P3') ||
    impactLabel.startsWith('Medium')
  ) {
    return 'Medium';
  }
  return 'Low';
}

function defaultImpactLabelForCategory(
  category: AuditCategory,
  priority: QuestionPriority
): QuestionImpactLabel {
  if (category === 'Dates & Timeline') return '2. Timeline & Deadline';
  if (category === 'Constraints') return '3. Budget & Constraints';
  if (category === 'Responsibilities' || priority === 'Low') {
    return '4. Content & Ownership';
  }
  return '1. Scope & Deliverables';
}

export interface DeterministicGuardrailInput {
  auditItems: AuditItem[];
  checklist: AnalysisApiResponse['checklist'];
  questions: AnalysisApiResponse['questions'];
  originalText: string;
  replyTexts?: string[];
  scanRepliesForVagueTerms?: boolean;
}

export interface DeterministicGuardrailResult {
  auditItems: AuditItem[];
  checklist: AnalysisApiResponse['checklist'];
  questions: AnalysisApiResponse['questions'];
  report: GuardrailReport;
}

export function runDeterministicGuardrails(
  input: DeterministicGuardrailInput
): DeterministicGuardrailResult {
  const replyTexts = input.replyTexts ?? [];
  let verifiedQuoteCount = 0;
  let demotedUnverifiedCount = 0;
  const demotedRequirementsLower: string[] = [];

  const verifiedItems: AuditItem[] = (input.auditItems ?? []).map((item, idx) => {
    const id = item.id && item.id.trim().length > 0 ? item.id.trim() : `audit-${idx + 1}`;

    if (item.status === 'MISSING') {
      return {
        ...item,
        id,
        verbatimQuote: undefined,
        quoteSource: undefined,
        flaggedPhrase: undefined,
      };
    }

    const match = verifyQuoteInSources(item.verbatimQuote, input.originalText, replyTexts);
    if (match) {
      verifiedQuoteCount += 1;
      let verifiedFlagged = item.flaggedPhrase?.trim() || undefined;
      if (item.status === 'UNCLEAR' && verifiedFlagged) {
        const flagInQuote = findQuoteRange(match.verbatimSlice, verifiedFlagged);
        if (flagInQuote) {
          verifiedFlagged = match.verbatimSlice.slice(flagInQuote.start, flagInQuote.end);
        }
      }

      return {
        ...item,
        id,
        verbatimQuote: match.verbatimSlice,
        quoteSource: match.source,
        flaggedPhrase: item.status === 'UNCLEAR' ? verifiedFlagged : undefined,
      };
    }

    demotedUnverifiedCount += 1;
    demotedRequirementsLower.push(item.requirement.toLowerCase());

    const baseRequirement = item.requirement.trim();
    const tbcRequirement = baseRequirement.toLowerCase().includes('to be confirmed')
      ? baseRequirement
      : `${baseRequirement} [To be confirmed]`;

    return {
      ...item,
      id,
      status: 'MISSING',
      requirement: tbcRequirement,
      verbatimQuote: undefined,
      quoteSource: undefined,
      flaggedPhrase: undefined,
      demotedUnverified: true,
      riskNote:
        'Auto-demoted to Missing: the AI could not link this item to an exact verbatim quote in the client message. Marked [To be confirmed].',
    };
  });

  const latestReply = replyTexts.length > 0 ? replyTexts[replyTexts.length - 1] : '';
  const textToScan = input.scanRepliesForVagueTerms && latestReply ? latestReply : input.originalText;
  const sourceTag: 'original' | 'reply' =
    input.scanRepliesForVagueTerms && latestReply ? 'reply' : 'original';

  const detectedMatches = detectDeterministicVagueTerms(textToScan);
  const detectedVagueTerms = detectedMatches.map((m) => m.flaggedPhrase);
  let injectedVagueTermsCount = 0;

  const normalizedQuestions: AnalysisApiResponse['questions'] = (input.questions ?? []).map((q) => {
    const impactLabel = q.impactLabel ?? defaultImpactLabelForCategory(q.category, q.priority);
    return {
      ...q,
      impactLabel,
      priority: mapImpactLabelToPriority(impactLabel, q.priority),
    };
  });

  const confirmedReplyCategories = new Set(
    verifiedItems
      .filter((i) => i.status === 'CONFIRMED' && i.quoteSource === 'reply')
      .map((i) => i.category)
  );

  for (const hit of detectedMatches) {
    const phraseLower = hit.flaggedPhrase.toLowerCase();

    const alreadyCovered = verifiedItems.some((item) => {
      if (item.status !== 'UNCLEAR') return false;
      const flagMatch = item.flaggedPhrase?.toLowerCase().includes(phraseLower);
      const reqMatch = item.requirement.toLowerCase().includes(phraseLower);
      return Boolean(flagMatch || reqMatch);
    });

    if (alreadyCovered) continue;

    if (sourceTag === 'original' && confirmedReplyCategories.has(hit.category)) {
      continue;
    }

    const injectedId = `guardrail-vague-${hit.ruleId}`;
    verifiedItems.push({
      id: injectedId,
      category: hit.category,
      requirement: `Ambiguous phrasing "${hit.flaggedPhrase}" requires concrete definition [To be confirmed]`,
      status: 'UNCLEAR',
      verbatimQuote: hit.verbatimQuote,
      quoteSource: sourceTag,
      flaggedPhrase: hit.flaggedPhrase,
      riskNote: hit.riskNote,
      detectedByGuardrail: true,
    });
    injectedVagueTermsCount += 1;

    const hasCoveringQuestion = normalizedQuestions.some(
      (q) =>
        q.question.toLowerCase().includes(phraseLower) ||
        q.reason.toLowerCase().includes(phraseLower)
    );
    if (!hasCoveringQuestion) {
      normalizedQuestions.push({
        linkedAuditItemId: injectedId,
        priority: hit.priority,
        impactLabel: hit.impactLabel,
        category: hit.category,
        question: hit.question,
        reason: hit.riskNote,
      });
    }
  }

  for (const item of verifiedItems) {
    if (!item.demotedUnverified) continue;
    const hasQuestion = normalizedQuestions.some((q) => q.linkedAuditItemId === item.id);
    if (!hasQuestion) {
      const cleanReq = item.requirement.replace(/\s*\[To be confirmed\]/gi, '').trim();
      const impactLabel = defaultImpactLabelForCategory(item.category, 'High');
      normalizedQuestions.push({
        linkedAuditItemId: item.id,
        priority: mapImpactLabelToPriority(impactLabel, 'High'),
        impactLabel,
        category: item.category,
        question: `Could you confirm whether "${cleanReq}" is part of this project scope?`,
        reason: 'Could not be verified verbatim in your message — confirming avoids unapproved scope.',
      });
    }
  }

  const sanitizedChecklist = (input.checklist ?? []).map((entry) => {
    const labelLower = entry.label.trim().toLowerCase();
    const matchesDemoted = demotedRequirementsLower.some(
      (req) =>
        req.length >= 6 &&
        (labelLower.includes(req.slice(0, Math.min(req.length, 24))) ||
          req.includes(labelLower.slice(0, Math.min(labelLower.length, 24))))
    );

    if (matchesDemoted) {
      const cleanLabel = entry.label.trim();
      return {
        ...entry,
        label: cleanLabel.toLowerCase().includes('to be confirmed')
          ? cleanLabel
          : `${cleanLabel} [To be confirmed]`,
        isToBeConfirmed: true,
      };
    }

    return {
      ...entry,
      isToBeConfirmed:
        Boolean(entry.isToBeConfirmed) || entry.label.toLowerCase().includes('to be confirmed'),
    };
  });

  return {
    auditItems: verifiedItems,
    checklist: sanitizedChecklist,
    questions: normalizedQuestions,
    report: {
      verifiedQuoteCount,
      demotedUnverifiedCount,
      hallucinationsBlocked: demotedUnverifiedCount,
      injectedVagueTermsCount,
      detectedVagueTerms,
    },
  };
}

export function computeStructuredVersionDiff(params: {
  prevSession: BriefSessionState;
  nextAuditItems: AuditItem[];
  apiResolvedChanges: ReanalysisApiResponse['resolvedChanges'];
  latestReplyText: string;
  nextQuestionsCount: number;
}): {
  verifiedResolvedChanges: ReanalysisApiResponse['resolvedChanges'];
  structuredDiff: StructuredVersionDiff;
} {
  const nextVersion = params.prevSession.version + 1;
  const prevOpenItems = params.prevSession.auditItems.filter((i) => i.status !== 'CONFIRMED');
  const prevOpenById = new Map(prevOpenItems.map((i) => [i.id, i]));
  const prevOpenByCategory = new Map<string, AuditItem[]>();
  for (const item of prevOpenItems) {
    const list = prevOpenByCategory.get(item.category) ?? [];
    list.push(item);
    prevOpenByCategory.set(item.category, list);
  }

  const verifiedResolvedChanges: ReanalysisApiResponse['resolvedChanges'] = (
    params.apiResolvedChanges ?? []
  ).map((chg) => {
    if (!chg.evidenceQuote || !chg.evidenceQuote.trim()) {
      return { ...chg, evidenceQuote: undefined };
    }
    const match = findQuoteRange(params.latestReplyText, chg.evidenceQuote);
    return {
      ...chg,
      evidenceQuote: match
        ? params.latestReplyText.slice(match.start, match.end)
        : undefined,
    };
  });

  const seenFields = new Set(
    verifiedResolvedChanges.map((c) => c.fieldOrCategory.trim().toLowerCase())
  );

  for (const item of params.nextAuditItems) {
    if (item.status !== 'CONFIRMED' || item.quoteSource !== 'reply') continue;

    const prevMatch =
      prevOpenById.get(item.id) ?? (prevOpenByCategory.get(item.category) ?? [])[0];
    if (!prevMatch) continue;

    const fieldKey = item.category.toLowerCase();
    if (seenFields.has(fieldKey)) continue;
    seenFields.add(fieldKey);

    verifiedResolvedChanges.push({
      fieldOrCategory: item.category,
      previousState:
        prevMatch.status === 'UNCLEAR' && prevMatch.flaggedPhrase
          ? `Unclear ("${prevMatch.flaggedPhrase}")`
          : '[To be confirmed]',
      newState: `Confirmed: ${item.requirement}`,
      evidenceQuote: item.verbatimQuote,
    });
  }

  const promotedToConfirmed: ChangeAuditEntry[] = verifiedResolvedChanges.map((c, idx) => ({
    id: `diff-v${nextVersion}-${idx + 1}`,
    fieldOrCategory: c.fieldOrCategory,
    previousState: c.previousState,
    newState: c.newState,
    evidenceQuote: c.evidenceQuote,
  }));

  const stillUnclear = params.nextAuditItems
    .filter((i) => i.status === 'UNCLEAR')
    .map((i) => ({
      id: i.id,
      category: i.category,
      requirement: i.requirement,
      flaggedPhrase: i.flaggedPhrase,
    }));

  const stillMissing = params.nextAuditItems
    .filter((i) => i.status === 'MISSING')
    .map((i) => ({
      id: i.id,
      category: i.category,
      requirement: i.requirement,
    }));

  return {
    verifiedResolvedChanges,
    structuredDiff: {
      fromVersion: params.prevSession.version,
      toVersion: nextVersion,
      promotedToConfirmed,
      stillUnclear,
      stillMissing,
      remainingQuestionsCount: params.nextQuestionsCount,
    },
  };
}
