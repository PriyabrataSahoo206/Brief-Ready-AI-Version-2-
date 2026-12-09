import type {
  AnalysisApiResponse,
  AuditItem,
  BriefSections,
  BriefSessionState,
  GuardrailReport,
  ReanalysisApiResponse,
  StructuredVersionDiff,
} from '../types/brief.ts';
import {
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
} from '../utils/guardrails.ts';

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

export class BriefEngineError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'BriefEngineError';
    this.status = status;
  }
}

export interface InitialBriefEngineResult extends AnalysisApiResponse {
  guardrails: GuardrailReport;
  briefId?: string;
  session?: BriefSessionState;
}

export interface ReanalysisEngineResult extends ReanalysisApiResponse {
  guardrails: GuardrailReport;
  structuredDiff?: StructuredVersionDiff;
  session?: BriefSessionState;
}

/**
 * Browser-safe client proxy calling the authenticated Express `/api/analyze` endpoint.
 * All Gemini API calls run exclusively on the server so `GEMINI_API_KEY` never enters the browser.
 */
export async function analyzeClientRequest(cleanedText: string): Promise<InitialBriefEngineResult> {
  const res = await fetch('/api/analyze', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ rawRequest: cleanedText }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<InitialBriefEngineResult> & {
    error?: string;
  };

  if (!res.ok) {
    if (res.status === 422 && payload.isValidProjectRequest === false) {
      return {
        isValidProjectRequest: false,
        validationMessage:
          payload.validationMessage || 'The pasted text does not appear to be a valid project request.',
        projectTitle: '',
        emailSubject: '',
        auditItems: [],
        briefSections: {
          projectOverview: '[To be confirmed]',
          timelineAndMilestones: '[To be confirmed]',
          responsibilities: '[To be confirmed]',
          definitionOfDone: '[To be confirmed]',
        },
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
    throw new BriefEngineError(
      payload.error || payload.validationMessage || 'Unable to analyze project request.',
      res.status
    );
  }

  return payload as InitialBriefEngineResult;
}

/**
 * Browser-safe client proxy calling the authenticated Express `/api/reanalyze` endpoint.
 */
export async function reanalyzeWithClientReply(params: {
  briefId?: string;
  cleanedOriginalText: string;
  previousReplies: string[];
  newReplyText: string;
  currentAuditItems: AuditItem[];
  currentBriefSections: BriefSections;
  prevSession?: BriefSessionState;
}): Promise<ReanalysisEngineResult> {
  const res = await fetch('/api/reanalyze', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      briefId: params.briefId ?? params.prevSession?.id,
      cleanedOriginalText: params.cleanedOriginalText,
      previousReplies: params.previousReplies,
      rawReplyText: params.newReplyText,
      currentAuditItems: params.currentAuditItems,
      currentBriefSections: params.currentBriefSections,
      currentSession: params.prevSession,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<ReanalysisEngineResult> & {
    error?: string;
  };

  if (!res.ok) {
    if (res.status === 422 && payload.isValidReply === false) {
      return {
        isValidReply: false,
        validationMessage:
          payload.validationMessage || 'The pasted reply could not be processed.',
        projectTitle: '',
        emailSubject: '',
        auditItems: [],
        briefSections: {
          projectOverview: '[To be confirmed]',
          timelineAndMilestones: '[To be confirmed]',
          responsibilities: '[To be confirmed]',
          definitionOfDone: '[To be confirmed]',
        },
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
    throw new BriefEngineError(
      payload.error || payload.validationMessage || 'Unable to re-analyze client reply.',
      res.status
    );
  }

  return payload as ReanalysisEngineResult;
}
