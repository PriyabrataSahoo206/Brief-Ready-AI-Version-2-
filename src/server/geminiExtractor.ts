// Unified re-export delegating to the production hybrid AI + deterministic guardrail engine.
export {
  BriefEngineError,
  VAGUE_TERM_RULES,
  analyzeClientRequest,
  computeStructuredVersionDiff,
  detectDeterministicVagueTerms,
  normalizeForQuoteVerification,
  reanalyzeWithClientReply,
  runDeterministicGuardrails,
  verifyQuoteInSources,
} from '../../server/services/briefEngine';
export type {
  DetectedVagueMatch,
  DeterministicGuardrailInput,
  DeterministicGuardrailResult,
  InitialBriefEngineResult,
  ReanalysisEngineResult,
  VagueTermRule,
} from '../../server/services/briefEngine';
