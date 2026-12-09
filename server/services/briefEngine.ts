import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AnalysisApiResponse,
  AuditCategory,
  AuditItem,
  BriefSections,
  BriefSessionState,
  GuardrailReport,
  QuestionImpactLabel,
  ReanalysisApiResponse,
  StructuredVersionDiff,
} from '../../src/types/brief.ts';
import {
  computeMlIntelligenceReport,
  normalizeBriefSectionsPayload,
} from '../../src/utils/briefLogic.ts';
import {
  computeStructuredVersionDiff,
  detectDeterministicVagueTerms,
  mapImpactLabelToPriority,
  normalizeForQuoteVerification,
  runDeterministicGuardrails,
  VAGUE_TERM_RULES,
  verifyQuoteInSources,
  type DetectedVagueMatch,
  type DeterministicGuardrailInput,
  type DeterministicGuardrailResult,
  type VagueTermRule,
} from '../../src/utils/guardrails.ts';

export {
  computeStructuredVersionDiff,
  detectDeterministicVagueTerms,
  normalizeForQuoteVerification,
  runDeterministicGuardrails,
  VAGUE_TERM_RULES,
  verifyQuoteInSources,
  type DetectedVagueMatch,
  type DeterministicGuardrailInput,
  type DeterministicGuardrailResult,
  type VagueTermRule,
};

const DEFAULT_MODEL = 'gemini-4-hydrogen';

const PROHIBITED_LEGACY_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'gemini-2.5-flash',
]);

function resolveModelName(): string {
  const configured = (process.env.GEMINI_BRIEF_MODEL || '').trim();
  if (configured && !PROHIBITED_LEGACY_MODELS.has(configured.toLowerCase())) {
    return configured;
  }
  return DEFAULT_MODEL;
}

export class BriefEngineError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'BriefEngineError';
    this.status =
      status === 403 || status === 502 || status === 503 || status === 504 ? 424 : status;
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new BriefEngineError(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to run live project brief extraction.',
      424
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const AUDIT_CATEGORY_ENUM: AuditCategory[] = [
  'Deliverables',
  'Features',
  'Constraints',
  'Dates & Timeline',
  'Responsibilities',
  'Definition of Done',
];

const IMPACT_LABEL_ENUM: QuestionImpactLabel[] = [
  '1. Scope & Deliverables',
  '2. Timeline & Deadline',
  '3. Budget & Constraints',
  '4. Content & Ownership',
];

const CONFIRMED_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING, description: 'Short unique ID such as conf-1.' },
    category: { type: Type.STRING, enum: AUDIT_CATEGORY_ENUM },
    requirement: {
      type: Type.STRING,
      description: 'Concise statement of the explicitly confirmed requirement.',
    },
    verbatim_quote: {
      type: Type.STRING,
      description:
        'EXACT character-for-character substring copied directly from the user input. Never paraphrased.',
    },
    quote_source: {
      type: Type.STRING,
      enum: ['original', 'reply'],
      description: 'Whether the quote comes from the original request or a client reply.',
    },
  },
  required: ['id', 'category', 'requirement', 'verbatim_quote'],
};

const UNCLEAR_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING, description: 'Short unique ID such as unclear-1.' },
    category: { type: Type.STRING, enum: AUDIT_CATEGORY_ENUM },
    requirement: {
      type: Type.STRING,
      description: 'Concise statement of what is ambiguous or unquantified.',
    },
    verbatim_quote: {
      type: Type.STRING,
      description:
        'EXACT character-for-character substring copied directly from the user input containing the vague phrase.',
    },
    flagged_phrase: {
      type: Type.STRING,
      description:
        'The exact vague/subjective term (e.g. "modern", "quickly", "simple", "ASAP", "scalable", "secure").',
    },
    scoping_risk: {
      type: Type.STRING,
      description: 'Concise explanation of why this vague wording blocks accurate scoping or quoting.',
    },
    quote_source: {
      type: Type.STRING,
      enum: ['original', 'reply'],
    },
  },
  required: ['id', 'category', 'requirement', 'verbatim_quote', 'flagged_phrase', 'scoping_risk'],
};

const MISSING_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING, description: 'Short unique ID such as missing-1.' },
    category: { type: Type.STRING, enum: AUDIT_CATEGORY_ENUM },
    dimension: {
      type: Type.STRING,
      description:
        'Missing project dimension from the 11-point completeness checklist (Target audience, Number of pages/screens, Project budget, Deadline, Technology stack, Hosting and deployment, Content ownership, Third-party integrations, Maintenance requirements, Security requirements, Definition of Done).',
    },
    status_value: {
      type: Type.STRING,
      description: 'Always explicitly "To be confirmed".',
    },
    reason: {
      type: Type.STRING,
      description: 'Concise explanation of why this missing decision must be confirmed before quoting.',
    },
  },
  required: ['id', 'category', 'dimension', 'status_value', 'reason'],
};

const PRIORITIZED_QUESTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    linked_item_id: {
      type: Type.STRING,
      description: 'The id of the unclear_items or missing_items entry this question resolves.',
    },
    impact_tier: {
      type: Type.STRING,
      enum: IMPACT_LABEL_ENUM,
      description: 'Blocking impact ranking tier.',
    },
    category: { type: Type.STRING, enum: AUDIT_CATEGORY_ENUM },
    question: {
      type: Type.STRING,
      description: 'Short, non-leading, directly answerable clarification question for the client.',
    },
    reason: {
      type: Type.STRING,
      description: 'One-sentence explanation of how the answer affects scope, timeline, or budget.',
    },
  },
  required: ['impact_tier', 'category', 'question', 'reason'],
};

const DRAFT_BRIEF_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    projectOverview: {
      type: Type.STRING,
      description: 'Confirmed overview only. Mark any unstated audience/goal as "[To be confirmed]".',
    },
    confirmedScope: {
      type: Type.STRING,
      description: 'Explicitly confirmed project scope ONLY. Use "[To be confirmed]" for unresolved scope.',
    },
    featuresAndFunctionalities: {
      type: Type.STRING,
      description:
        'Explicitly confirmed features, user flows, and integrations ONLY. Use "[To be confirmed]" where absent.',
    },
    timelineAndMilestones: {
      type: Type.STRING,
      description:
        'Explicit calendar dates or concrete durations ONLY. Must state "[To be confirmed]" if no concrete date/duration was given.',
    },
    responsibilities: {
      type: Type.STRING,
      description: 'Confirmed Client vs. Builder ownership only. Use "[To be confirmed]" where absent.',
    },
    constraintsAndExclusions: {
      type: Type.STRING,
      description:
        'Confirmed budget, tech stack, hosting, security constraints, or explicit exclusions only. Use "[To be confirmed]" where absent.',
    },
    deliverables: {
      type: Type.STRING,
      description: 'Explicitly confirmed deliverables ONLY. Use "[To be confirmed]" where unresolved.',
    },
    definitionOfDone: {
      type: Type.STRING,
      description: 'Confirmed acceptance, QA, or sign-off criteria only. Use "[To be confirmed]" where absent.',
    },
    deliverables_checklist: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: {
            type: Type.STRING,
            description:
              'Deliverable built strictly from confirmed_items, or unresolved item explicitly suffixed with "[To be confirmed]".',
          },
          isToBeConfirmed: {
            type: Type.BOOLEAN,
            description: 'False ONLY for explicitly confirmed deliverables; true for unresolved items.',
          },
          sourceCategory: { type: Type.STRING, enum: AUDIT_CATEGORY_ENUM },
        },
        required: ['label', 'isToBeConfirmed', 'sourceCategory'],
      },
    },
  },
  required: [
    'projectOverview',
    'confirmedScope',
    'featuresAndFunctionalities',
    'timelineAndMilestones',
    'responsibilities',
    'constraintsAndExclusions',
    'deliverables',
    'definitionOfDone',
    'deliverables_checklist',
  ],
};

const INITIAL_ENGINE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isValidProjectRequest: {
      type: Type.BOOLEAN,
      description:
        'True if input is a genuine project, design, software, product, or freelance request. False for gibberish, recipes, spam, or unrelated prose.',
    },
    validationMessage: {
      type: Type.STRING,
      description: 'If invalid, concise reason why. Empty string if valid.',
    },
    projectTitle: {
      type: Type.STRING,
      description: 'Short neutral title strictly from confirmed facts in the input.',
    },
    emailSubject: {
      type: Type.STRING,
      description: 'Concise professional email subject for client clarification questions.',
    },
    confirmed_items: { type: Type.ARRAY, items: CONFIRMED_ITEM_SCHEMA },
    unclear_items: { type: Type.ARRAY, items: UNCLEAR_ITEM_SCHEMA },
    missing_items: { type: Type.ARRAY, items: MISSING_ITEM_SCHEMA },
    prioritized_questions: { type: Type.ARRAY, items: PRIORITIZED_QUESTION_SCHEMA },
    draft_brief: DRAFT_BRIEF_SCHEMA,
  },
  required: [
    'isValidProjectRequest',
    'projectTitle',
    'emailSubject',
    'confirmed_items',
    'unclear_items',
    'missing_items',
    'prioritized_questions',
    'draft_brief',
  ],
};

const REANALYSIS_ENGINE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isValidReply: {
      type: Type.BOOLEAN,
      description: 'True if the pasted client reply is readable and relevant to the project.',
    },
    validationMessage: { type: Type.STRING },
    projectTitle: { type: Type.STRING },
    emailSubject: { type: Type.STRING },
    confirmed_items: { type: Type.ARRAY, items: CONFIRMED_ITEM_SCHEMA },
    unclear_items: { type: Type.ARRAY, items: UNCLEAR_ITEM_SCHEMA },
    missing_items: { type: Type.ARRAY, items: MISSING_ITEM_SCHEMA },
    prioritized_questions: { type: Type.ARRAY, items: PRIORITIZED_QUESTION_SCHEMA },
    draft_brief: DRAFT_BRIEF_SCHEMA,
    resolved_changes: {
      type: Type.ARRAY,
      description: 'Structured v1 -> v2 diff entries promoted from the new client reply.',
      items: {
        type: Type.OBJECT,
        properties: {
          fieldOrCategory: { type: Type.STRING },
          previousState: { type: Type.STRING },
          newState: { type: Type.STRING },
          evidenceQuote: {
            type: Type.STRING,
            description: 'EXACT character-for-character verbatim quote copied from the NEW client reply.',
          },
        },
        required: ['fieldOrCategory', 'previousState', 'newState'],
      },
    },
  },
  required: [
    'isValidReply',
    'projectTitle',
    'emailSubject',
    'confirmed_items',
    'unclear_items',
    'missing_items',
    'prioritized_questions',
    'draft_brief',
    'resolved_changes',
  ],
};

interface RawEngineOutput {
  isValidProjectRequest?: boolean;
  isValidReply?: boolean;
  validationMessage?: string;
  projectTitle: string;
  emailSubject: string;
  confirmed_items: Array<{
    id: string;
    category: AuditCategory;
    requirement: string;
    verbatim_quote: string;
    quote_source?: 'original' | 'reply';
  }>;
  unclear_items: Array<{
    id: string;
    category: AuditCategory;
    requirement: string;
    verbatim_quote: string;
    flagged_phrase: string;
    scoping_risk: string;
    quote_source?: 'original' | 'reply';
  }>;
  missing_items: Array<{
    id: string;
    category: AuditCategory;
    dimension: string;
    status_value: string;
    reason: string;
  }>;
  prioritized_questions: Array<{
    linked_item_id?: string;
    impact_tier: QuestionImpactLabel;
    category: AuditCategory;
    question: string;
    reason: string;
  }>;
  draft_brief: {
    projectOverview: string;
    confirmedScope: string;
    featuresAndFunctionalities: string;
    timelineAndMilestones: string;
    responsibilities: string;
    constraintsAndExclusions: string;
    deliverables: string;
    definitionOfDone: string;
    deliverables_checklist: Array<{
      label: string;
      isToBeConfirmed: boolean;
      sourceCategory: AuditCategory;
    }>;
  };
  resolved_changes?: Array<{
    fieldOrCategory: string;
    previousState: string;
    newState: string;
    evidenceQuote?: string;
  }>;
}

const SYSTEM_INSTRUCTION = `You are BriefReady, a strict Zero-Assumption Project Brief & Evidence Verification Engine for freelancers, agencies, and small product teams.

NON-NEGOTIABLE ANTI-HALLUCINATION RULES:
1. NEVER invent, assume, estimate, or silently fill in missing page/screen counts, features, timelines, budgets, tech stacks, third-party integrations, hosting, target audiences, security standards, or content ownership.
2. Every confirmed_items and unclear_items entry MUST copy verbatim_quote CHARACTER-FOR-CHARACTER from the user's input text (emails, WhatsApp, Slack, or chat). Never paraphrase or correct typos inside verbatim_quote — a deterministic code verifier will demote any item whose quote does not exist verbatim in the input!
3. Classification rules:
   - confirmed_items: Only concrete deliverables, features, constraints, deadlines, responsibilities, or dependencies explicitly stated in the text with an exact verbatim_quote.
   - unclear_items: Ambiguous terms, subjective adjectives, or unquantified phrases (e.g. "modern", "clean", "simple", "fast", "quickly", "ASAP", "soon", "user-friendly", "responsive", "affordable", "standard", "scalable", "secure", "like Uber/Airbnb", "etc.") paired with their exact verbatim_quote, flagged_phrase, and scoping_risk.
   - missing_items: Critical project dimensions genuinely absent from the input — actively audit ALL 11 dimensions and emit a missing_items entry (with status_value = "To be confirmed") ONLY when genuinely missing (never treat checklist items as assumed requirements!):
     (1) Target audience
     (2) Number of pages/screens
     (3) Project budget
     (4) Deadline
     (5) Technology stack
     (6) Hosting and deployment
     (7) Content ownership
     (8) Third-party integrations
     (9) Maintenance requirements
     (10) Security requirements
     (11) Definition of Done
4. prioritized_questions: Generate professional, non-leading clarification questions linked to the corresponding unclear_items or missing_items id, ranked strictly in blocking order:
   - "1. Scope & Deliverables"
   - "2. Timeline & Deadline"
   - "3. Budget & Constraints"
   - "4. Content & Ownership"
5. draft_brief: Populate the 8 structured brief sections (projectOverview, confirmedScope, featuresAndFunctionalities, timelineAndMilestones, responsibilities, constraintsAndExclusions, deliverables, definitionOfDone) and deliverables_checklist strictly from confirmed_items ONLY. Every unresolved section or checklist item MUST explicitly state "[To be confirmed]". Never turn "ASAP" or "soon" into a calendar date.
6. If the input is NOT a genuine project/work request (e.g., gibberish, random prose, recipe, spam), set isValidProjectRequest = false with a concise validationMessage and return empty arrays.`;

function mapRawOutputToUnifiedLists(raw: RawEngineOutput): {
  auditItems: AuditItem[];
  checklist: AnalysisApiResponse['checklist'];
  questions: AnalysisApiResponse['questions'];
  briefSections: AnalysisApiResponse['briefSections'];
} {
  const auditItems: AuditItem[] = [
    ...(raw.confirmed_items ?? []).map((item, idx) => ({
      id: item.id?.trim() || `conf-${idx + 1}`,
      category: item.category,
      requirement: item.requirement.trim(),
      status: 'CONFIRMED' as const,
      verbatimQuote: item.verbatim_quote?.trim() || '',
      quoteSource: item.quote_source ?? ('original' as const),
    })),
    ...(raw.unclear_items ?? []).map((item, idx) => ({
      id: item.id?.trim() || `unclear-${idx + 1}`,
      category: item.category,
      requirement: item.requirement.trim(),
      status: 'UNCLEAR' as const,
      verbatimQuote: item.verbatim_quote?.trim() || '',
      quoteSource: item.quote_source ?? ('original' as const),
      flaggedPhrase: item.flagged_phrase?.trim() || undefined,
      riskNote: item.scoping_risk?.trim() || undefined,
    })),
    ...(raw.missing_items ?? []).map((item, idx) => {
      const dim = item.dimension?.trim() || 'Unspecified project decision';
      const label = dim.toLowerCase().includes('to be confirmed')
        ? dim
        : `${dim} — To be confirmed`;
      return {
        id: item.id?.trim() || `missing-${idx + 1}`,
        category: item.category,
        requirement: label,
        status: 'MISSING' as const,
        riskNote: item.reason?.trim() || undefined,
        auditDimension: dim,
      };
    }),
  ];

  const questions: AnalysisApiResponse['questions'] = (raw.prioritized_questions ?? []).map(
    (q) => ({
      linkedAuditItemId: q.linked_item_id?.trim() || undefined,
      priority: mapImpactLabelToPriority(q.impact_tier, 'Medium'),
      impactLabel: q.impact_tier,
      category: q.category,
      question: q.question.trim(),
      reason: q.reason?.trim() || '',
    })
  );

  const brief = raw.draft_brief;
  const briefSections = normalizeBriefSectionsPayload(brief);

  const checklist: AnalysisApiResponse['checklist'] = (brief?.deliverables_checklist ?? []).map(
    (c) => ({
      label: c.label.trim(),
      isToBeConfirmed: Boolean(c.isToBeConfirmed),
      sourceCategory: c.sourceCategory,
    })
  );

  return { auditItems, checklist, questions, briefSections };
}

function extractFriendlyGeminiError(err: unknown): { message: string; status: number } {
  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;

  let rawMessage = err instanceof Error ? err.message : 'Gemini API request failed.';
  if (rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: { message?: string; status?: string } };
      if (parsed?.error?.message) {
        rawMessage = parsed.error.message;
      }
    } catch {
      // Keep original message if not valid JSON
    }
  }
  return { message: rawMessage, status };
}

async function generateStructuredJsonWithRetry<T>(params: {
  prompt: string;
  schema: Record<string, unknown>;
  errorContext: string;
}): Promise<T> {
  const ai = getAiClient();
  const primaryModel = resolveModelName();
  const candidateModels =
    primaryModel === 'gemini-3.1-flash-lite'
      ? [primaryModel]
      : [primaryModel, 'gemini-3.1-flash-lite'];

  let lastError: unknown;

  for (const model of candidateModels) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: params.prompt,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: params.schema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            seed: 42,
          },
        });

        const text = response.text?.trim();
        if (!text) {
          throw new BriefEngineError(
            `The Gemini ${params.errorContext} returned an empty response. Please retry.`,
            424
          );
        }

        try {
          return JSON.parse(text) as T;
        } catch {
          throw new BriefEngineError(
            `Failed to parse structured JSON from Gemini ${params.errorContext}. Please retry.`,
            424
          );
        }
      } catch (err: unknown) {
        lastError = err;
        const { status } = extractFriendlyGeminiError(err);

        if (status === 400 || status === 401 || status === 403 || status === 404 || status === 429) {
          const friendly = extractFriendlyGeminiError(err);
          throw new BriefEngineError(friendly.message, friendly.status);
        }

        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      }
    }
  }

  const friendly = extractFriendlyGeminiError(lastError);
  throw new BriefEngineError(friendly.message, friendly.status);
}

export interface InitialBriefEngineResult extends AnalysisApiResponse {
  guardrails: GuardrailReport;
}

export async function analyzeClientRequest(cleanedText: string): Promise<InitialBriefEngineResult> {
  if (!cleanedText || !cleanedText.trim()) {
    throw new BriefEngineError(
      'Cannot generate a brief from empty input. Paste a real client request first.',
      422
    );
  }

  const prompt = `Audit the following real client project request strictly using Zero-Assumption rules.

--- BEGIN CLIENT REQUEST ---
${cleanedText}
--- END CLIENT REQUEST ---

Return structured JSON with confirmed_items (exact verbatim_quote), unclear_items (exact verbatim_quote + flagged_phrase + scoping_risk), missing_items across the 11 critical dimensions (status_value = "To be confirmed"), prioritized_questions, and the 8-section draft_brief.`;

  const raw = await generateStructuredJsonWithRetry<RawEngineOutput>({
    prompt,
    schema: INITIAL_ENGINE_SCHEMA,
    errorContext: 'extraction engine',
  });

  if (raw.isValidProjectRequest === false) {
    return {
      isValidProjectRequest: false,
      validationMessage:
        raw.validationMessage?.trim() ||
        'The pasted text does not look like a client project request.',
      projectTitle: '',
      emailSubject: '',
      auditItems: [],
      briefSections: normalizeBriefSectionsPayload(undefined),
      checklist: [],
      questions: [],
      guardrails: {
        verifiedQuoteCount: 0,
        demotedUnverifiedCount: 0,
        hallucinationsBlocked: 0,
        injectedVagueTermsCount: 0,
        detectedVagueTerms: [],
      },
    };
  }

  const unified = mapRawOutputToUnifiedLists(raw);
  const guarded = runDeterministicGuardrails({
    auditItems: unified.auditItems,
    checklist: unified.checklist,
    questions: unified.questions,
    originalText: cleanedText,
  });

  const mlAnalysis = computeMlIntelligenceReport({
    auditItems: guarded.auditItems,
    questions: guarded.questions,
    guardrails: guarded.report,
  });

  const resolvedTitle = raw.projectTitle?.trim() || 'Untitled Project Brief';

  return {
    isValidProjectRequest: true,
    validationMessage: '',
    projectTitle: resolvedTitle,
    emailSubject: raw.emailSubject?.trim() || `Project Clarifications — ${resolvedTitle}`,
    auditItems: guarded.auditItems,
    briefSections: unified.briefSections,
    checklist: guarded.checklist,
    questions: guarded.questions,
    guardrails: guarded.report,
    mlAnalysis,
  };
}

export interface ReanalysisEngineResult extends ReanalysisApiResponse {
  guardrails: GuardrailReport;
  structuredDiff?: StructuredVersionDiff;
}

export async function reanalyzeWithClientReply(params: {
  cleanedOriginalText: string;
  previousReplies: string[];
  newReplyText: string;
  currentAuditItems: AuditItem[];
  currentBriefSections: BriefSections;
  prevSession?: BriefSessionState;
}): Promise<ReanalysisEngineResult> {
  if (!params.newReplyText || !params.newReplyText.trim()) {
    throw new BriefEngineError('Please provide a non-empty client reply to update the brief.', 422);
  }

  const priorAuditSummary = params.currentAuditItems
    .map(
      (i) =>
        `[${i.id}] ${i.status} | ${i.category}: ${i.requirement}${
          i.verbatimQuote ? ` (Quote: "${i.verbatimQuote}")` : ''
        }`
    )
    .join('\n');

  const priorRepliesBlock =
    params.previousReplies.length > 0
      ? params.previousReplies
          .map((r, idx) => `--- PREVIOUS CLIENT REPLY #${idx + 1} ---\n${r}`)
          .join('\n\n')
      : '';

  const prompt = `Re-audit this project using BOTH the original client request and the newly received client reply.

--- ORIGINAL CLIENT REQUEST ---
${params.cleanedOriginalText}
--- END ORIGINAL CLIENT REQUEST ---

${priorRepliesBlock ? `${priorRepliesBlock}\n` : ''}
--- NEW CLIENT REPLY ---
${params.newReplyText}
--- END NEW CLIENT REPLY ---

--- PREVIOUS AUDIT STATE (v${params.prevSession?.version ?? 1}) ---
${priorAuditSummary}
--- END PREVIOUS AUDIT STATE ---

INSTRUCTIONS:
1. Promote any previously UNCLEAR or MISSING items explicitly answered in the NEW CLIENT REPLY into confirmed_items with the EXACT character-for-character verbatim_quote from the NEW CLIENT REPLY and quote_source = "reply".
2. Preserve previously confirmed items from the original request in confirmed_items with quote_source = "original" and their exact verbatim_quote.
3. Keep still-unanswered items in unclear_items or missing_items ("To be confirmed") — NEVER guess or fill in absent details.
4. Update the 8 draft_brief sections so newly confirmed facts replace "[To be confirmed]", leaving unresolved fields as "[To be confirmed]".
5. Update prioritized_questions ONLY for remaining unclear_items and missing_items.
6. In resolved_changes, list every field promoted from v1 to v2 with its exact verbatim evidenceQuote from the NEW CLIENT REPLY.`;

  const raw = await generateStructuredJsonWithRetry<RawEngineOutput>({
    prompt,
    schema: REANALYSIS_ENGINE_SCHEMA,
    errorContext: 'v1 -> v2 re-analysis engine',
  });

  if (raw.isValidReply === false) {
    return {
      isValidReply: false,
      validationMessage:
        raw.validationMessage?.trim() ||
        'The pasted client reply could not be processed as project clarification text.',
      projectTitle: raw.projectTitle || '',
      emailSubject: raw.emailSubject || '',
      auditItems: [],
      briefSections: normalizeBriefSectionsPayload(undefined),
      checklist: [],
      questions: [],
      resolvedChanges: [],
      guardrails: {
        verifiedQuoteCount: 0,
        demotedUnverifiedCount: 0,
        hallucinationsBlocked: 0,
        injectedVagueTermsCount: 0,
        detectedVagueTerms: [],
      },
    };
  }

  const allReplies = [...params.previousReplies, params.newReplyText];
  const unified = mapRawOutputToUnifiedLists(raw);
  const guarded = runDeterministicGuardrails({
    auditItems: unified.auditItems,
    checklist: unified.checklist,
    questions: unified.questions,
    originalText: params.cleanedOriginalText,
    replyTexts: allReplies,
    scanRepliesForVagueTerms: true,
  });

  let verifiedResolvedChanges = raw.resolved_changes ?? [];
  let structuredDiff: StructuredVersionDiff | undefined;

  if (params.prevSession) {
    const computed = computeStructuredVersionDiff({
      prevSession: params.prevSession,
      nextAuditItems: guarded.auditItems,
      apiResolvedChanges: verifiedResolvedChanges,
      latestReplyText: params.newReplyText,
      nextQuestionsCount: guarded.questions.length,
    });
    verifiedResolvedChanges = computed.verifiedResolvedChanges;
    structuredDiff = computed.structuredDiff;
  }

  const mlAnalysis = computeMlIntelligenceReport({
    auditItems: guarded.auditItems,
    questions: guarded.questions,
    guardrails: guarded.report,
  });

  return {
    isValidReply: true,
    validationMessage: '',
    projectTitle: raw.projectTitle?.trim() || params.prevSession?.projectTitle || 'Project Brief',
    emailSubject: raw.emailSubject?.trim() || params.prevSession?.emailSubject || '',
    auditItems: guarded.auditItems,
    briefSections: unified.briefSections,
    checklist: guarded.checklist,
    questions: guarded.questions,
    resolvedChanges: verifiedResolvedChanges,
    guardrails: guarded.report,
    mlAnalysis,
    structuredDiff,
  };
}
