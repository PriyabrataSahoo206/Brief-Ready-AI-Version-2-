import type {
  AnalysisApiResponse,
  ApiBriefSectionsPayload,
  AuditCategory,
  AuditItem,
  BriefSectionKey,
  BriefSections,
  BriefSessionState,
  CategoryBreakdownEntry,
  ChangeAuditEntry,
  ChecklistItem,
  ClientQuestion,
  GuardrailReport,
  MessageChannel,
  MissingDimensionAuditEntry,
  MlAnalysisReport,
  MlRecommendation,
  QuestionPriority,
  ReadinessSummary,
  ReanalysisApiResponse,
} from '../types/brief.ts';
import { AUDIT_CATEGORIES } from '../types/brief.ts';

export const MAX_INPUT_CHARS = 12000;
export const STORAGE_KEY = 'briefready_active_session_v1';

export const BRIEF_SECTION_META: Array<{ key: BriefSectionKey; title: string; number: string }> = [
  { key: 'projectOverview', title: 'Project Overview', number: '01' },
  { key: 'confirmedScope', title: 'Confirmed Scope', number: '02' },
  { key: 'featuresAndFunctionalities', title: 'Features & Functionalities', number: '03' },
  { key: 'timelineAndMilestones', title: 'Timeline & Milestones', number: '04' },
  { key: 'responsibilities', title: 'Responsibilities', number: '05' },
  { key: 'constraintsAndExclusions', title: 'Constraints & Exclusions', number: '06' },
  { key: 'deliverables', title: 'Deliverables', number: '07' },
  { key: 'definitionOfDone', title: 'Definition of Done', number: '08' },
];

export const CRITICAL_MISSING_DIMENSIONS: Array<{
  key: string;
  label: string;
  keywords: RegExp;
  defaultCategory: AuditCategory;
}> = [
  {
    key: 'target_audience',
    label: 'Target audience',
    keywords: /\b(target audience|audience|persona|users?|customers?|patients?|buyers?|members?)\b/i,
    defaultCategory: 'Features',
  },
  {
    key: 'page_screen_count',
    label: 'Number of pages/screens',
    keywords: /\b(page|pages|screen|screens|view|views|route|routes|template)\b/i,
    defaultCategory: 'Deliverables',
  },
  {
    key: 'project_budget',
    label: 'Project budget',
    keywords: /\b(budget|cost|price|pricing|fee|rate|usd|eur|inr|\$|€|£)\b/i,
    defaultCategory: 'Constraints',
  },
  {
    key: 'deadline',
    label: 'Deadline',
    keywords: /\b(deadline|launch date|due|timeline|milestone|delivery date|target date|schedule|week|month)\b/i,
    defaultCategory: 'Dates & Timeline',
  },
  {
    key: 'technology_stack',
    label: 'Technology stack',
    keywords: /\b(tech|technology|stack|framework|react|next|vue|wordpress|shopify|webflow|node|python|rails|database|cms)\b/i,
    defaultCategory: 'Constraints',
  },
  {
    key: 'hosting_deployment',
    label: 'Hosting and deployment',
    keywords: /\b(host|hosting|deploy|deployment|vercel|netlify|aws|gcp|cloud|server|domain|dns)\b/i,
    defaultCategory: 'Constraints',
  },
  {
    key: 'content_ownership',
    label: 'Content ownership',
    keywords: /\b(content|copy|copywriting|photos?|images?|assets?|branding|logo|text ownership)\b/i,
    defaultCategory: 'Responsibilities',
  },
  {
    key: 'third_party_integrations',
    label: 'Third-party integrations',
    keywords: /\b(integration|integrations|api|stripe|paypal|crm|hubspot|salesforce|mailchimp|analytics|oauth|webhook|third[- ]party)\b/i,
    defaultCategory: 'Features',
  },
  {
    key: 'maintenance_requirements',
    label: 'Maintenance requirements',
    keywords: /\b(maintenance|support|retainer|post[- ]launch|sla|updates?|ongoing|backup)\b/i,
    defaultCategory: 'Responsibilities',
  },
  {
    key: 'security_requirements',
    label: 'Security requirements',
    keywords: /\b(security|secure|auth|authentication|ssl|tls|gdpr|hipaa|pci|soc ?2|encryption|privacy|rbac)\b/i,
    defaultCategory: 'Constraints',
  },
  {
    key: 'definition_of_done',
    label: 'Definition of Done',
    keywords: /\b(definition of done|acceptance|sign[- ]?off|qa|testing|handoff|approval|uat)\b/i,
    defaultCategory: 'Definition of Done',
  },
];

export interface PreprocessResult {
  cleanedText: string;
  strippedFooter: string;
  hadFooterStripped: boolean;
}

const FOOTER_START_PATTERNS: RegExp[] = [
  /(?:^|\r?\n)--[ \t]*\r?\n/,
  /(?:^|\r?\n)_{5,}[ \t]*\r?\n/,
  /(?:^|\r?\n)(?:Sent from my (?:iPhone|iPad|Android|Samsung|Galaxy|Pixel|BlackBerry|mobile device)|Get Outlook for (?:iOS|Android|Mac|Windows))\b/i,
  /(?:^|\r?\n)(?:CONFIDENTIALITY NOTICE|CONFIDENTIAL|LEGAL DISCLAIMER|DISCLAIMER|PRIVILEGED AND CONFIDENTIAL)[:\s-]/i,
  /(?:^|\r?\n)This (?:email|e-mail|message|communication)(?: and any attachments?)? (?:is|are) (?:intended solely|confidential|privileged)/i,
  /(?:^|\r?\n)Please consider the environment before printing this e-?mail/i,
];

export function preprocessClientText(rawText: string): PreprocessResult {
  if (!rawText) {
    return { cleanedText: '', strippedFooter: '', hadFooterStripped: false };
  }

  let earliestCut = rawText.length;

  for (const pattern of FOOTER_START_PATTERNS) {
    const match = pattern.exec(rawText);
    if (match && match.index !== undefined) {
      const before = rawText.slice(0, match.index).trim();
      if (before.length >= 20 && match.index < earliestCut) {
        earliestCut = match.index;
      }
    }
  }

  if (earliestCut < rawText.length) {
    const cleanedText = rawText.slice(0, earliestCut).trimEnd();
    const strippedFooter = rawText.slice(earliestCut).trim();
    if (strippedFooter.length > 0 && cleanedText.trim().length >= 20) {
      return {
        cleanedText,
        strippedFooter,
        hadFooterStripped: true,
      };
    }
  }

  return {
    cleanedText: rawText.trim(),
    strippedFooter: '',
    hadFooterStripped: false,
  };
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateClientInput(rawText: string): ValidationResult {
  if (!rawText || rawText.trim().length === 0) {
    return {
      valid: false,
      error: 'Please paste a client project request before running analysis.',
    };
  }

  if (rawText.length > MAX_INPUT_CHARS) {
    return {
      valid: false,
      error: `Input exceeds the ${MAX_INPUT_CHARS.toLocaleString()}-character limit. Trim unrelated thread history and try again.`,
    };
  }

  const trimmed = rawText.trim();
  if (trimmed.length < 20) {
    return {
      valid: false,
      error: 'The pasted text is too short to analyze as a project request. Paste the full client message.',
    };
  }

  const words = trimmed.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g) ?? [];
  if (words.length < 4) {
    return {
      valid: false,
      error: 'This does not look like a readable project request. Paste an actual email, chat, or client message.',
    };
  }

  const lettersOnly = trimmed.replace(/[^A-Za-z]/g, '');
  if (lettersOnly.length >= 12) {
    const vowels = (lettersOnly.match(/[AEIOUYaeiouy]/g) ?? []).length;
    const vowelRatio = vowels / lettersOnly.length;
    const hasRepeatedCharSpam = /(.)\1{6,}/.test(trimmed);
    const avgWordLen = lettersOnly.length / Math.max(words.length, 1);

    if (hasRepeatedCharSpam || vowelRatio < 0.14 || avgWordLen > 16) {
      return {
        valid: false,
        error: 'The pasted text appears to be gibberish or corrupted characters. Please paste a genuine client request.',
      };
    }
  }

  return { valid: true };
}

export function computeReadinessScore(auditItems: AuditItem[]): ReadinessSummary {
  const confirmedCount = auditItems.filter((item) => item.status === 'CONFIRMED').length;
  const unclearCount = auditItems.filter((item) => item.status === 'UNCLEAR').length;
  const missingCount = auditItems.filter((item) => item.status === 'MISSING').length;
  const totalCount = auditItems.length;

  const score =
    totalCount === 0
      ? 0
      : Math.round(((confirmedCount * 10 + unclearCount * 3) * 10) / totalCount);

  if (score < 40) {
    return {
      score,
      confirmedCount,
      unclearCount,
      missingCount,
      totalCount,
      riskTier: 'high',
      bannerMessage:
        'High Scope Risk — Do Not Quote Fixed Price Until Missing Decisions Are Clarified',
    };
  }

  if (score <= 75) {
    return {
      score,
      confirmedCount,
      unclearCount,
      missingCount,
      totalCount,
      riskTier: 'partial',
      bannerMessage: 'Partial Clarity — Resolve Open Client Questions Before Kickoff',
    };
  }

  return {
    score,
    confirmedCount,
    unclearCount,
    missingCount,
    totalCount,
    riskTier: 'ready',
    bannerMessage: 'High Clarity — Ready for Scope Sign-Off',
  };
}

export interface TextRange {
  start: number;
  end: number;
}

export function findQuoteRange(sourceText: string, quote: string | undefined): TextRange | null {
  if (!sourceText || !quote) return null;
  const trimmedQuote = quote.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
  if (trimmedQuote.length < 2) return null;

  const exactIdx = sourceText.indexOf(trimmedQuote);
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + trimmedQuote.length };
  }

  const lowerSource = sourceText.toLowerCase();
  const lowerQuote = trimmedQuote.toLowerCase();
  const ciIdx = lowerSource.indexOf(lowerQuote);
  if (ciIdx !== -1) {
    return { start: ciIdx, end: ciIdx + trimmedQuote.length };
  }

  const normalizedChars: string[] = [];
  const origIndices: number[] = [];
  let prevWasSpace = false;

  for (let i = 0; i < sourceText.length; i++) {
    const ch = sourceText[i];
    const isSpace = /\s/.test(ch);
    if (isSpace) {
      if (!prevWasSpace && normalizedChars.length > 0) {
        normalizedChars.push(' ');
        origIndices.push(i);
      }
      prevWasSpace = true;
    } else {
      const normalizedCh = ch === '’' || ch === '‘' ? "'" : ch === '“' || ch === '”' ? '"' : ch.toLowerCase();
      normalizedChars.push(normalizedCh);
      origIndices.push(i);
      prevWasSpace = false;
    }
  }

  const normSource = normalizedChars.join('');
  const normQuote = trimmedQuote
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();

  const normIdx = normSource.indexOf(normQuote);
  if (normIdx !== -1 && normQuote.length > 0) {
    const start = origIndices[normIdx];
    const endIdxInNorm = normIdx + normQuote.length - 1;
    const end = origIndices[endIdxInNorm] + 1;
    if (start !== undefined && end !== undefined && end > start) {
      return { start, end };
    }
  }

  return null;
}

export function verifyVerbatimQuotes(
  items: AuditItem[],
  originalText: string,
  latestReplyText?: string
): AuditItem[] {
  return items.map((item, idx) => {
    const id = item.id && item.id.trim().length > 0 ? item.id : `audit-${idx + 1}`;

    if (item.status === 'MISSING') {
      return {
        ...item,
        id,
        verbatimQuote: undefined,
        quoteSource: undefined,
        flaggedPhrase: undefined,
      };
    }

    const quote = item.verbatimQuote?.trim();
    if (quote) {
      if (latestReplyText) {
        const replyMatch = findQuoteRange(latestReplyText, quote);
        if (replyMatch) {
          return {
            ...item,
            id,
            verbatimQuote: latestReplyText.slice(replyMatch.start, replyMatch.end),
            quoteSource: 'reply',
          };
        }
      }

      const origMatch = findQuoteRange(originalText, quote);
      if (origMatch) {
        return {
          ...item,
          id,
          verbatimQuote: originalText.slice(origMatch.start, origMatch.end),
          quoteSource: 'original',
        };
      }
    }

    if (item.manuallyAdjusted) {
      return {
        ...item,
        id,
        quoteSource: item.quoteSource ?? 'original',
      };
    }

    const cleanReq = item.requirement.trim();
    return {
      ...item,
      id,
      status: 'MISSING',
      requirement: cleanReq.toLowerCase().includes('to be confirmed')
        ? cleanReq
        : `${cleanReq} [To be confirmed]`,
      verbatimQuote: undefined,
      quoteSource: undefined,
      flaggedPhrase: undefined,
      demotedUnverified: true,
      riskNote:
        item.riskNote ||
        'Auto-demoted to Missing: could not verify an exact verbatim quote in the client message.',
    };
  });
}

const PRIORITY_ORDER: Record<QuestionPriority, number> = {
  High: 0,
  Medium: 1,
  Low: 2,
};

export const BLOCKING_IMPACT_GROUPS = [
  '1. Scope & Deliverables',
  '2. Timeline & Deadline',
  '3. Budget & Constraints',
  '4. Content & Ownership',
] as const;

export type CanonicalPriorityTier = (typeof BLOCKING_IMPACT_GROUPS)[number];

const TIER_ORDER: Record<CanonicalPriorityTier, number> = {
  '1. Scope & Deliverables': 0,
  '2. Timeline & Deadline': 1,
  '3. Budget & Constraints': 2,
  '4. Content & Ownership': 3,
};

export function normalizeQuestionImpactLabel(
  q: Pick<ClientQuestion, 'impactLabel' | 'category' | 'priority'> & {
    question?: string;
    reason?: string;
  }
): CanonicalPriorityTier {
  const label = q.impactLabel;
  if (
    label === '1. Scope & Deliverables' ||
    label === 'P1 - Scope & Deliverables' ||
    label === 'High: Scope & Deliverables'
  ) {
    return '1. Scope & Deliverables';
  }
  if (label === '2. Timeline & Deadline') {
    return '2. Timeline & Deadline';
  }
  if (label === '3. Budget & Constraints') {
    return '3. Budget & Constraints';
  }
  if (
    label === '4. Content & Ownership' ||
    label === 'P3 - Content & Ownership' ||
    label === 'Medium: Content & Ownership' ||
    label === 'P4 - Preferences & Edge Cases' ||
    label === 'Low: Preferences'
  ) {
    return '4. Content & Ownership';
  }
  if (label === 'P2 - Timeline & Budget' || label === 'High: Timeline & Budget') {
    if (q.category === 'Dates & Timeline') return '2. Timeline & Deadline';
    if (q.category === 'Constraints') return '3. Budget & Constraints';
    const combined = `${q.question ?? ''} ${q.reason ?? ''}`.toLowerCase();
    if (/\b(budget|cost|price|pricing|hosting|domain|stack|constraint)\b/.test(combined)) {
      return '3. Budget & Constraints';
    }
    return '2. Timeline & Deadline';
  }
  if (q.category === 'Dates & Timeline') return '2. Timeline & Deadline';
  if (q.category === 'Constraints') return '3. Budget & Constraints';
  if (q.category === 'Responsibilities') return '4. Content & Ownership';
  return '1. Scope & Deliverables';
}

export function sortQuestionsByPriority(questions: ClientQuestion[]): ClientQuestion[] {
  return [...questions].sort((a, b) => {
    const tierDiff =
      TIER_ORDER[normalizeQuestionImpactLabel(a)] - TIER_ORDER[normalizeQuestionImpactLabel(b)];
    if (tierDiff !== 0) return tierDiff;
    return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
  });
}

export interface VagueTextSpan {
  id: string;
  start: number;
  end: number;
  phrase: string;
  riskNote: string;
  auditItemId?: string;
}

const INLINE_VAGUE_PATTERNS: Array<{ id: string; pattern: RegExp; riskNote: string }> = [
  {
    id: 'modern',
    pattern: /\bmodern\b/gi,
    riskNote: 'Subjective visual style ("modern") varies widely without concrete reference sites or brand guidelines.',
  },
  {
    id: 'clean',
    pattern: /\bclean\b/gi,
    riskNote: 'Subjective layout term ("clean") does not define component density or visual system expectations.',
  },
  {
    id: 'simple',
    pattern: /\bsimple\b/gi,
    riskNote: 'Subjective complexity term ("simple") hides concrete feature counts and workflow states.',
  },
  {
    id: 'fast',
    pattern: /\bfast\b/gi,
    riskNote: 'Unquantified phrase ("fast") could mean page-speed SLA or an accelerated delivery schedule.',
  },
  {
    id: 'quickly',
    pattern: /\bquickly\b/gi,
    riskNote: 'Unquantified urgency ("quickly") cannot be scheduled or priced for rush fees without a calendar date.',
  },
  {
    id: 'asap',
    pattern: /\bASAP\b|\bas soon as possible\b/gi,
    riskNote: 'Unquantified urgency ("ASAP") creates immediate scheduling and rush-pricing risk.',
  },
  {
    id: 'soon',
    pattern: /\bsoon\b/gi,
    riskNote: 'Relative timeframe ("soon") prevents locking sprint milestones or launch commitments.',
  },
  {
    id: 'user-friendly',
    pattern: /\buser[\s-]friendly\b/gi,
    riskNote: 'Subjective usability phrase ("user-friendly") lacks measurable acceptance or accessibility criteria.',
  },
  {
    id: 'responsive',
    pattern: /\bresponsive\b/gi,
    riskNote: 'Broad compatibility term ("responsive") needs confirmation on exact target devices and browsers.',
  },
  {
    id: 'affordable',
    pattern: /\baffordable\b|\bbudget[\s-]friendly\b|\bnot too expensive\b/gi,
    riskNote: 'Subjective budget wording ("affordable") lacks a numeric budget ceiling or phase-1 scope bounds.',
  },
  {
    id: 'standard',
    pattern: /\bstandard\b/gi,
    riskNote: 'Implicit scope phrase ("standard") assumes unstated pages or features that vary per client.',
  },
  {
    id: 'scalable',
    pattern: /\bscalable\b/gi,
    riskNote: 'Unquantified architecture term ("scalable") lacks concrete traffic or user-volume projections.',
  },
  {
    id: 'secure',
    pattern: /\bsecure\b/gi,
    riskNote: 'Unqualified security wording ("secure") lacks specific auth, encryption, or compliance criteria.',
  },
  {
    id: 'like-major-app',
    pattern: /\blike\s+(?:Uber|Airbnb|Amazon|Netflix|Stripe|Notion|Shopify|Spotify|Instagram|WhatsApp|Slack|Trello|Figma|LinkedIn|DoorDash|Fiverr|Upwork)\b/gi,
    riskNote: 'Brand comparison implies massive platform scope unless narrowed to 2–3 concrete MVP workflows.',
  },
  {
    id: 'etc',
    pattern: /\betc\.?(?=\s|$|[,;)\]])/gi,
    riskNote: 'Open-ended list marker ("etc.") leaves deliverables unbounded and risks scope creep.',
  },
];

export function findVagueHighlightSpans(
  sourceText: string,
  auditItems: AuditItem[]
): VagueTextSpan[] {
  if (!sourceText) return [];
  const rawSpans: VagueTextSpan[] = [];

  for (const item of auditItems) {
    if (item.status !== 'UNCLEAR') continue;
    const phraseTarget = item.flaggedPhrase?.trim() || item.verbatimQuote?.trim();
    if (!phraseTarget || phraseTarget.length < 2) continue;
    const range = findQuoteRange(sourceText, phraseTarget);
    if (range) {
      rawSpans.push({
        id: `audit-vague-${item.id}`,
        start: range.start,
        end: range.end,
        phrase: sourceText.slice(range.start, range.end),
        riskNote:
          item.riskNote?.trim() ||
          `Ambiguous wording ("${sourceText.slice(range.start, range.end)}") needs concrete client confirmation before quoting.`,
        auditItemId: item.id,
      });
    }
  }

  for (const rule of INLINE_VAGUE_PATTERNS) {
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(sourceText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      rawSpans.push({
        id: `regex-vague-${rule.id}-${start}`,
        start,
        end,
        phrase: match[0],
        riskNote: rule.riskNote,
      });
      if (match[0].length === 0) break;
    }
  }

  rawSpans.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (Boolean(a.auditItemId) !== Boolean(b.auditItemId)) {
      return a.auditItemId ? -1 : 1;
    }
    return b.end - b.start - (a.end - a.start);
  });

  const merged: VagueTextSpan[] = [];
  for (const span of rawSpans) {
    const prev = merged[merged.length - 1];
    if (!prev || span.start >= prev.end) {
      merged.push(span);
    }
  }

  return merged;
}

/**
 * Computes transparent ML Intelligence Engine metrics (Modules A–E) deterministically
 * from verified audit items, open questions, and detected vague terms.
 */
export function computeMlIntelligenceReport(params: {
  auditItems: AuditItem[];
  questions: Array<{ priority: QuestionPriority; category: AuditCategory; question: string; reason: string }>;
  guardrails?: GuardrailReport;
}): MlAnalysisReport {
  const { auditItems, questions, guardrails } = params;
  const readiness = computeReadinessScore(auditItems);

  // Module A: Requirement Classification Breakdown
  const categoryBreakdown: CategoryBreakdownEntry[] = AUDIT_CATEGORIES.map((category) => {
    const entries = auditItems.filter((item) => item.category === category);
    return {
      category,
      confirmed: entries.filter((i) => i.status === 'CONFIRMED').length,
      unclear: entries.filter((i) => i.status === 'UNCLEAR').length,
      missing: entries.filter((i) => i.status === 'MISSING').length,
      total: entries.length,
    };
  });

  // Module B: Ambiguity Detection Score (0-100)
  const unclearItems = auditItems.filter((i) => i.status === 'UNCLEAR');
  const flaggedTerms = Array.from(
    new Set([
      ...(guardrails?.detectedVagueTerms ?? []),
      ...unclearItems
        .map((i) => i.flaggedPhrase?.trim())
        .filter((v): v is string => Boolean(v)),
    ])
  );
  const unclearRatio = auditItems.length > 0 ? unclearItems.length / auditItems.length : 0;
  const rawAmbiguity = Math.min(
    100,
    Math.round(unclearRatio * 65 + Math.min(flaggedTerms.length, 6) * 6)
  );
  const ambiguityScore = auditItems.length === 0 ? 0 : rawAmbiguity;
  const ambiguityLevel: 'Low' | 'Moderate' | 'High' =
    ambiguityScore >= 55 ? 'High' : ambiguityScore >= 25 ? 'Moderate' : 'Low';
  const ambiguityExplanation =
    flaggedTerms.length > 0
      ? `Detected ${unclearItems.length} ambiguous requirement${
          unclearItems.length === 1 ? '' : 's'
        } containing subjective or unquantified language (${flaggedTerms
          .slice(0, 5)
          .map((t) => `"${t}"`)
          .join(', ')}${flaggedTerms.length > 5 ? ', ...' : ''}).`
      : unclearItems.length > 0
      ? `Detected ${unclearItems.length} unquantified requirement${
          unclearItems.length === 1 ? '' : 's'
        } requiring measurable acceptance criteria.`
      : 'No subjective or unquantified vague phrasing was detected in the verified text.';

  // Module C: 11-Point Missing Information Detection Matrix
  const missingDimensionsMatrix: MissingDimensionAuditEntry[] = CRITICAL_MISSING_DIMENSIONS.map(
    (dim) => {
      const matched = auditItems.filter((item) => {
        const hay = `${item.auditDimension ?? ''} ${item.requirement} ${item.riskNote ?? ''} ${
          item.verbatimQuote ?? ''
        }`;
        return dim.keywords.test(hay);
      });

      const confirmedHit = matched.find((m) => m.status === 'CONFIRMED');
      if (confirmedHit) {
        return {
          key: dim.key,
          label: dim.label,
          status: 'CONFIRMED',
          detail: confirmedHit.requirement,
        };
      }

      const unclearHit = matched.find((m) => m.status === 'UNCLEAR');
      if (unclearHit) {
        return {
          key: dim.key,
          label: dim.label,
          status: 'UNCLEAR',
          detail: unclearHit.requirement,
        };
      }

      const missingHit = matched.find((m) => m.status === 'MISSING');
      return {
        key: dim.key,
        label: dim.label,
        status: 'MISSING',
        detail: missingHit?.requirement || `${dim.label} — [To be confirmed]`,
      };
    }
  );

  // Module D: Project Completeness Score Breakdown
  const confirmedRatioPercent =
    readiness.totalCount > 0
      ? Math.round((readiness.confirmedCount / readiness.totalCount) * 100)
      : 0;
  const completenessSummary = `${readiness.confirmedCount} of ${readiness.totalCount} audited items confirmed (${confirmedRatioPercent}%), ${readiness.unclearCount} flagged unclear, and ${readiness.missingCount} missing critical decisions.`;

  // Module E: AI Recommendation Engine (top blocking decisions before quoting)
  const highQuestions = questions.filter((q) => q.priority === 'High');
  const medQuestions = questions.filter((q) => q.priority === 'Medium');
  const orderedRecSources = [...highQuestions, ...medQuestions].slice(0, 4);
  const recommendations: MlRecommendation[] = orderedRecSources.map((q, idx) => ({
    id: `rec-${idx + 1}`,
    priority: q.priority,
    title: `${q.category}: ${q.question}`,
    rationale: q.reason || 'Unresolved scope decision affects estimation accuracy.',
    action:
      q.priority === 'High'
        ? 'Require written client answer before quoting fixed pricing or dates.'
        : 'Confirm preference in discovery follow-up.',
  }));

  if (recommendations.length === 0 && readiness.missingCount === 0 && readiness.unclearCount === 0) {
    recommendations.push({
      id: 'rec-ready',
      priority: 'Low',
      title: 'All audited items are backed by verbatim client quotes',
      rationale: 'No high-severity ambiguities or missing scope fields remain in this draft.',
      action: 'Export the brief (.md / PDF) for client sign-off.',
    });
  }

  return {
    categoryBreakdown,
    ambiguityScore,
    ambiguityLevel,
    ambiguityExplanation,
    flaggedTerms,
    missingDimensionsMatrix,
    completenessBreakdown: {
      score: readiness.score,
      confirmedCount: readiness.confirmedCount,
      unclearCount: readiness.unclearCount,
      missingCount: readiness.missingCount,
      confirmedRatioPercent,
      summary: completenessSummary,
      disclaimer:
        'Completeness and Ambiguity scores are deterministic heuristics over extracted scope items—not a custom-trained predictive model or a commercial SOW guarantee.',
    },
    recommendations,
    methodologyNote:
      'Powered by structured Gemini LLM requirement classification paired with deterministic regex ambiguity scanning and exact-substring quote verification.',
  };
}

export function composeClientMessage(
  questions: ClientQuestion[],
  channel: MessageChannel,
  emailSubject: string,
  projectTitle: string
): string {
  const selected = sortQuestionsByPriority(questions.filter((q) => q.selected && q.question.trim().length > 0));

  if (selected.length === 0) {
    return channel === 'email'
      ? `Subject: ${emailSubject || `Quick clarifications — ${projectTitle}`}\n\nNo open questions are currently selected. Select one or more questions on the left to build your message.`
      : 'No open questions are currently selected. Select one or more questions on the left to build your chat message.';
  }

  if (channel === 'chat') {
    const lines: string[] = [
      `Thanks for sending over the details! Before I lock in scope, timeline, and pricing, could you quickly clarify a few items?`,
      '',
    ];
    selected.forEach((q) => {
      const prefix = q.priority === 'High' ? '[Priority] ' : '';
      lines.push(`• ${prefix}${q.question.trim()}`);
    });
    lines.push('');
    lines.push('Once you confirm these, I can share the finalized scope and exact estimate.');
    return lines.join('\n');
  }

  const subject = emailSubject?.trim() || `Clarifying a few details before we finalize scope — ${projectTitle}`;
  const high = selected.filter((q) => q.priority === 'High');
  const medium = selected.filter((q) => q.priority === 'Medium');
  const low = selected.filter((q) => q.priority === 'Low');

  const lines: string[] = [
    `Subject: ${subject}`,
    '',
    'Hi,',
    '',
    'Thank you for sharing the project details. I have reviewed everything you sent and documented all confirmed requirements.',
    'To ensure there are no hidden assumptions before we finalize the timeline and pricing, could you confirm the following points?',
    '',
  ];

  let counter = 1;

  if (high.length > 0) {
    lines.push('Key Decisions Needed Before Pricing & Timeline:');
    high.forEach((q) => {
      lines.push(`${counter}. ${q.question.trim()}`);
      counter++;
    });
    lines.push('');
  }

  if (medium.length > 0) {
    lines.push('Scope & Delivery Clarifications:');
    medium.forEach((q) => {
      lines.push(`${counter}. ${q.question.trim()}`);
      counter++;
    });
    lines.push('');
  }

  if (low.length > 0) {
    lines.push('Additional Details:');
    low.forEach((q) => {
      lines.push(`${counter}. ${q.question.trim()}`);
      counter++;
    });
    lines.push('');
  }

  lines.push(
    'As soon as you reply with these details, I will update the project brief and send over a clear timeline and final quote for sign-off.'
  );
  lines.push('');
  lines.push('Best regards,');

  return lines.join('\n');
}

function ensureNonEmptyBriefText(text: string | undefined): string {
  const trimmed = text?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : '[To be confirmed]';
}

/**
 * Normalizes either the 8-section payload or a legacy 6-section brief payload
 * into the canonical 8 BriefSections map without losing existing content.
 */
export function normalizeBriefSectionsPayload(
  raw: Partial<ApiBriefSectionsPayload> | BriefSections | Record<string, unknown> | undefined
): Record<BriefSectionKey, string> {
  const src = (raw ?? {}) as Record<string, unknown>;
  const getStr = (key: string): string | undefined => {
    const val = src[key];
    if (typeof val === 'string') return val;
    if (val && typeof val === 'object' && 'content' in val && typeof (val as { content: unknown }).content === 'string') {
      return (val as { content: string }).content;
    }
    return undefined;
  };

  const legacyDeliverables = getStr('confirmedDeliverables');
  const legacyConstraints = getStr('constraintsAndTechnical');

  return {
    projectOverview: ensureNonEmptyBriefText(getStr('projectOverview')),
    confirmedScope: ensureNonEmptyBriefText(getStr('confirmedScope') ?? legacyDeliverables),
    featuresAndFunctionalities: ensureNonEmptyBriefText(
      getStr('featuresAndFunctionalities') ?? legacyDeliverables
    ),
    timelineAndMilestones: ensureNonEmptyBriefText(getStr('timelineAndMilestones')),
    responsibilities: ensureNonEmptyBriefText(getStr('responsibilities')),
    constraintsAndExclusions: ensureNonEmptyBriefText(
      getStr('constraintsAndExclusions') ?? legacyConstraints
    ),
    deliverables: ensureNonEmptyBriefText(getStr('deliverables') ?? legacyDeliverables),
    definitionOfDone: ensureNonEmptyBriefText(getStr('definitionOfDone')),
  };
}

export function buildBriefSectionsState(
  raw: Partial<ApiBriefSectionsPayload> | BriefSections | Record<string, unknown> | undefined
): BriefSections {
  const normalized = normalizeBriefSectionsPayload(raw);
  const src = (raw ?? {}) as Record<string, unknown>;
  const isEdited = (key: string) => {
    const v = src[key];
    return Boolean(v && typeof v === 'object' && 'editedByUser' in v && (v as { editedByUser: boolean }).editedByUser);
  };

  return {
    projectOverview: {
      key: 'projectOverview',
      title: 'Project Overview',
      content: normalized.projectOverview,
      editedByUser: isEdited('projectOverview'),
    },
    confirmedScope: {
      key: 'confirmedScope',
      title: 'Confirmed Scope',
      content: normalized.confirmedScope,
      editedByUser: isEdited('confirmedScope'),
    },
    featuresAndFunctionalities: {
      key: 'featuresAndFunctionalities',
      title: 'Features & Functionalities',
      content: normalized.featuresAndFunctionalities,
      editedByUser: isEdited('featuresAndFunctionalities'),
    },
    timelineAndMilestones: {
      key: 'timelineAndMilestones',
      title: 'Timeline & Milestones',
      content: normalized.timelineAndMilestones,
      editedByUser: isEdited('timelineAndMilestones'),
    },
    responsibilities: {
      key: 'responsibilities',
      title: 'Responsibilities',
      content: normalized.responsibilities,
      editedByUser: isEdited('responsibilities'),
    },
    constraintsAndExclusions: {
      key: 'constraintsAndExclusions',
      title: 'Constraints & Exclusions',
      content: normalized.constraintsAndExclusions,
      editedByUser: isEdited('constraintsAndExclusions'),
    },
    deliverables: {
      key: 'deliverables',
      title: 'Deliverables',
      content: normalized.deliverables,
      editedByUser: isEdited('deliverables'),
    },
    definitionOfDone: {
      key: 'definitionOfDone',
      title: 'Definition of Done',
      content: normalized.definitionOfDone,
      editedByUser: isEdited('definitionOfDone'),
    },
  };
}

export function buildInitialSession(
  rawOriginalText: string,
  cleanedOriginalText: string,
  strippedOriginalFooter: string,
  apiData: AnalysisApiResponse
): BriefSessionState {
  const verifiedAudit = verifyVerbatimQuotes(apiData.auditItems, cleanedOriginalText);
  const briefSections = buildBriefSectionsState(apiData.briefSections);

  const checklist: ChecklistItem[] = (apiData.checklist ?? []).map((item, idx) => ({
    id: `chk-${Date.now()}-${idx + 1}`,
    label: item.label.trim(),
    completed: false,
    isToBeConfirmed: Boolean(item.isToBeConfirmed) || item.label.includes('[To be confirmed]'),
    sourceCategory: item.sourceCategory,
    editedByUser: false,
  }));

  const questions: ClientQuestion[] = sortQuestionsByPriority(
    (apiData.questions ?? []).map((q, idx) => ({
      id: `q-${Date.now()}-${idx + 1}`,
      linkedAuditItemId: q.linkedAuditItemId,
      priority: q.priority,
      impactLabel: normalizeQuestionImpactLabel(q),
      category: q.category,
      question: q.question.trim(),
      reason: q.reason?.trim() || '',
      selected: true,
    }))
  );

  const demotedCount = Math.max(
    apiData.guardrails?.hallucinationsBlocked ?? apiData.guardrails?.demotedUnverifiedCount ?? 0,
    verifiedAudit.filter((i) => i.demotedUnverified).length
  );
  const verifiedQuoteCount = verifiedAudit.filter(
    (i) => i.status !== 'MISSING' && Boolean(i.verbatimQuote)
  ).length;

  const guardrails: GuardrailReport = {
    verifiedQuoteCount,
    demotedUnverifiedCount: demotedCount,
    hallucinationsBlocked: demotedCount,
    injectedVagueTermsCount: apiData.guardrails?.injectedVagueTermsCount ?? 0,
    detectedVagueTerms: apiData.guardrails?.detectedVagueTerms ?? [],
  };

  const mlAnalysis =
    apiData.mlAnalysis ??
    computeMlIntelligenceReport({
      auditItems: verifiedAudit,
      questions,
      guardrails,
    });

  return {
    version: 1,
    rawOriginalText,
    cleanedOriginalText,
    strippedOriginalFooter,
    projectTitle: apiData.projectTitle?.trim() || 'Untitled Project Brief',
    clientReplies: [],
    auditItems: verifiedAudit,
    briefSections,
    checklist,
    questions,
    versionHistory: [],
    messageChannel: 'email',
    emailSubject:
      apiData.emailSubject?.trim() ||
      `Clarifying project details — ${apiData.projectTitle || 'Untitled Project Brief'}`,
    hasUnsavedEdits: false,
    analyzedAt: new Date().toISOString(),
    guardrails,
    mlAnalysis,
  };
}

export function mergeReanalysisResult(
  prev: BriefSessionState,
  rawReplyText: string,
  cleanedReplyText: string,
  strippedReplyFooter: string,
  apiData: ReanalysisApiResponse
): BriefSessionState {
  const nextVersion = prev.version + 1;
  const combinedRepliesText = [
    ...prev.clientReplies.map((r) => r.cleanedText),
    cleanedReplyText,
  ].join('\n\n');

  const verifiedAudit = verifyVerbatimQuotes(
    apiData.auditItems,
    prev.cleanedOriginalText,
    combinedRepliesText
  );

  const normalizedIncomingSections = normalizeBriefSectionsPayload(apiData.briefSections);
  const prevNormalizedSections = buildBriefSectionsState(prev.briefSections);
  const nextBriefSections: BriefSections = { ...prevNormalizedSections };
  const sectionAutoChanges: ChangeAuditEntry[] = [];

  for (const meta of BRIEF_SECTION_META) {
    const prevSec = prevNormalizedSections[meta.key];
    const incomingContent = ensureNonEmptyBriefText(normalizedIncomingSections[meta.key]);

    if (prevSec.editedByUser) {
      nextBriefSections[meta.key] = prevSec;
    } else {
      const wasTbc = prevSec.content.includes('[To be confirmed]');
      const isNowResolved = !incomingContent.includes('[To be confirmed]') && incomingContent !== prevSec.content;

      nextBriefSections[meta.key] = {
        ...prevSec,
        content: incomingContent,
        editedByUser: false,
      };

      if (wasTbc && isNowResolved) {
        sectionAutoChanges.push({
          id: `chg-sec-${nextVersion}-${meta.key}`,
          fieldOrCategory: meta.title,
          previousState: '[To be confirmed]',
          newState: 'Confirmed from client reply',
        });
      }
    }
  }

  const userPreservedChecklist = prev.checklist.filter((item) => item.editedByUser);
  const userLabelsLower = new Set(userPreservedChecklist.map((c) => c.label.toLowerCase()));
  const prevCompletionByLabel = new Map(
    prev.checklist.map((c) => [c.label.toLowerCase(), c.completed])
  );

  const incomingChecklist: ChecklistItem[] = (apiData.checklist ?? [])
    .filter((item) => !userLabelsLower.has(item.label.trim().toLowerCase()))
    .map((item, idx) => ({
      id: `chk-v${nextVersion}-${Date.now()}-${idx + 1}`,
      label: item.label.trim(),
      completed: prevCompletionByLabel.get(item.label.trim().toLowerCase()) ?? false,
      isToBeConfirmed: Boolean(item.isToBeConfirmed) || item.label.includes('[To be confirmed]'),
      sourceCategory: item.sourceCategory,
      editedByUser: false,
    }));

  const nextChecklist = [...incomingChecklist, ...userPreservedChecklist];

  const nextQuestions: ClientQuestion[] = sortQuestionsByPriority(
    (apiData.questions ?? []).map((q, idx) => ({
      id: `q-v${nextVersion}-${Date.now()}-${idx + 1}`,
      linkedAuditItemId: q.linkedAuditItemId,
      priority: q.priority,
      impactLabel: normalizeQuestionImpactLabel(q),
      category: q.category,
      question: q.question.trim(),
      reason: q.reason?.trim() || '',
      selected: true,
    }))
  );

  const apiChanges: ChangeAuditEntry[] = (apiData.resolvedChanges ?? []).map((chg, idx) => ({
    id: `chg-v${nextVersion}-${idx + 1}`,
    fieldOrCategory: chg.fieldOrCategory,
    previousState: chg.previousState,
    newState: chg.newState,
    evidenceQuote: chg.evidenceQuote,
  }));

  const existingCategories = new Set(apiChanges.map((c) => c.fieldOrCategory.toLowerCase()));
  const mergedChanges = [
    ...apiChanges,
    ...sectionAutoChanges.filter((c) => !existingCategories.has(c.fieldOrCategory.toLowerCase())),
  ];

  const replyRecord = {
    version: nextVersion,
    rawText: rawReplyText,
    cleanedText: cleanedReplyText,
    strippedFooter: strippedReplyFooter || undefined,
    timestamp: new Date().toISOString(),
  };

  const previousScore = computeReadinessScore(prev.auditItems).score;
  const nextScore = computeReadinessScore(verifiedAudit).score;

  const historyEntry = {
    fromVersion: prev.version,
    toVersion: nextVersion,
    timestamp: new Date().toISOString(),
    replyExcerpt:
      cleanedReplyText.length > 140 ? `${cleanedReplyText.slice(0, 140)}…` : cleanedReplyText,
    previousScore,
    nextScore,
    changes:
      mergedChanges.length > 0
        ? mergedChanges
        : [
            {
              id: `chg-v${nextVersion}-fallback`,
              fieldOrCategory: 'Client Reply Processed',
              previousState: `v${prev.version} Audit`,
              newState: 'Re-evaluated against new client reply (no unresolved items newly confirmed)',
            },
          ],
  };

  const demotedCount = Math.max(
    apiData.guardrails?.hallucinationsBlocked ?? apiData.guardrails?.demotedUnverifiedCount ?? 0,
    verifiedAudit.filter((i) => i.demotedUnverified).length
  );
  const verifiedQuoteCount = verifiedAudit.filter(
    (i) => i.status !== 'MISSING' && Boolean(i.verbatimQuote)
  ).length;

  const nextGuardrails: GuardrailReport = {
    verifiedQuoteCount,
    demotedUnverifiedCount: demotedCount,
    hallucinationsBlocked: demotedCount,
    injectedVagueTermsCount:
      (prev.guardrails?.injectedVagueTermsCount ?? 0) +
      (apiData.guardrails?.injectedVagueTermsCount ?? 0),
    detectedVagueTerms: Array.from(
      new Set([
        ...(prev.guardrails?.detectedVagueTerms ?? []),
        ...(apiData.guardrails?.detectedVagueTerms ?? []),
      ])
    ),
  };

  const mlAnalysis =
    apiData.mlAnalysis ??
    computeMlIntelligenceReport({
      auditItems: verifiedAudit,
      questions: nextQuestions,
      guardrails: nextGuardrails,
    });

  return {
    ...prev,
    version: nextVersion,
    projectTitle: apiData.projectTitle?.trim() || prev.projectTitle,
    emailSubject: apiData.emailSubject?.trim() || prev.emailSubject,
    clientReplies: [...prev.clientReplies, replyRecord],
    auditItems: verifiedAudit,
    briefSections: nextBriefSections,
    checklist: nextChecklist,
    questions: nextQuestions,
    versionHistory: [historyEntry, ...prev.versionHistory],
    hasUnsavedEdits: true,
    guardrails: nextGuardrails,
    mlAnalysis,
  };
}

export function generateBriefMarkdown(session: BriefSessionState): string {
  const readiness = computeReadinessScore(session.auditItems);
  const normalizedSections = buildBriefSectionsState(session.briefSections);
  const ml =
    session.mlAnalysis ??
    computeMlIntelligenceReport({
      auditItems: session.auditItems,
      questions: session.questions,
      guardrails: session.guardrails,
    });

  const lines: string[] = [
    `# ${session.projectTitle} — Project Brief (v${session.version})`,
    '',
    `> **Project Completeness Score:** ${readiness.score}% (${readiness.confirmedCount} Confirmed · ${readiness.unclearCount} Unclear · ${readiness.missingCount} Missing)`,
    `> **Ambiguity Score:** ${ml.ambiguityScore}/100 (${ml.ambiguityLevel})`,
    `> **Scope Risk Assessment:** ${readiness.bannerMessage}`,
    '',
  ];

  for (const meta of BRIEF_SECTION_META) {
    const sec = normalizedSections[meta.key];
    lines.push(`## ${meta.number}. ${meta.title}`);
    lines.push('');
    lines.push(sec.content.trim() || '[To be confirmed]');
    lines.push('');
  }

  lines.push('## Deliverables Checklist');
  lines.push('');
  if (session.checklist.length === 0) {
    lines.push('- [ ] [To be confirmed]');
  } else {
    session.checklist.forEach((item) => {
      const box = item.completed ? '[x]' : '[ ]';
      const suffix =
        item.isToBeConfirmed && !item.label.includes('[To be confirmed]')
          ? ' [To be confirmed]'
          : '';
      lines.push(`- ${box} ${item.label}${suffix}`);
    });
  }

  const openItems = session.auditItems.filter((i) => i.status !== 'CONFIRMED');
  if (openItems.length > 0) {
    lines.push('');
    lines.push('## Unresolved Decisions (Unclear / Missing)');
    lines.push('');
    openItems.forEach((item) => {
      lines.push(`- **${item.status}** (${item.category}): ${item.requirement}`);
    });
  }

  return lines.join('\n');
}

export function generateChecklistText(checklist: ChecklistItem[]): string {
  if (checklist.length === 0) return '- [ ] [To be confirmed]';
  return checklist
    .map((item) => {
      const box = item.completed ? '[x]' : '[ ]';
      const suffix =
        item.isToBeConfirmed && !item.label.includes('[To be confirmed]')
          ? ' [To be confirmed]'
          : '';
      return `- ${box} ${item.label}${suffix}`;
    })
    .join('\n');
}

export function sanitizeSessionFromStorage(raw: unknown): BriefSessionState | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<BriefSessionState>;
  if (
    typeof candidate.cleanedOriginalText !== 'string' ||
    candidate.cleanedOriginalText.trim().length === 0 ||
    !Array.isArray(candidate.auditItems) ||
    !candidate.briefSections ||
    !Array.isArray(candidate.checklist) ||
    !Array.isArray(candidate.questions)
  ) {
    return null;
  }

  const normalizedSections = buildBriefSectionsState(candidate.briefSections);
  const mlAnalysis =
    candidate.mlAnalysis ??
    computeMlIntelligenceReport({
      auditItems: candidate.auditItems,
      questions: candidate.questions,
      guardrails: candidate.guardrails,
    });

  return {
    id: candidate.id,
    version: typeof candidate.version === 'number' && candidate.version >= 1 ? candidate.version : 1,
    rawOriginalText: candidate.rawOriginalText ?? candidate.cleanedOriginalText,
    cleanedOriginalText: candidate.cleanedOriginalText,
    strippedOriginalFooter: candidate.strippedOriginalFooter ?? '',
    projectTitle: candidate.projectTitle ?? 'Project Brief',
    clientName: candidate.clientName,
    clientEmail: candidate.clientEmail,
    clientWhatsapp: candidate.clientWhatsapp,
    clientReplies: Array.isArray(candidate.clientReplies) ? candidate.clientReplies : [],
    auditItems: candidate.auditItems,
    briefSections: normalizedSections,
    checklist: candidate.checklist,
    questions: candidate.questions,
    versionHistory: Array.isArray(candidate.versionHistory) ? candidate.versionHistory : [],
    messageChannel: candidate.messageChannel === 'chat' ? 'chat' : 'email',
    emailSubject: candidate.emailSubject ?? '',
    hasUnsavedEdits: Boolean(candidate.hasUnsavedEdits),
    analyzedAt: candidate.analyzedAt ?? new Date().toISOString(),
    guardrails: candidate.guardrails,
    mlAnalysis,
  };
}

export function getCategoryCounts(items: AuditItem[]): Record<AuditCategory, number> {
  const counts: Record<AuditCategory, number> = {
    Deliverables: 0,
    Features: 0,
    Constraints: 0,
    'Dates & Timeline': 0,
    Responsibilities: 0,
    'Definition of Done': 0,
  };
  for (const item of items) {
    if (counts[item.category] !== undefined) {
      counts[item.category] += 1;
    }
  }
  return counts;
}
