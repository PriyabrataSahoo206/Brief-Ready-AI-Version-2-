export type RequirementStatus = 'CONFIRMED' | 'UNCLEAR' | 'MISSING';

export type AuditCategory =
  | 'Deliverables'
  | 'Features'
  | 'Constraints'
  | 'Dates & Timeline'
  | 'Responsibilities'
  | 'Definition of Done';

export const AUDIT_CATEGORIES: AuditCategory[] = [
  'Deliverables',
  'Features',
  'Constraints',
  'Dates & Timeline',
  'Responsibilities',
  'Definition of Done',
];

export type QuestionPriority = 'High' | 'Medium' | 'Low';

export type QuestionImpactLabel =
  | '1. Scope & Deliverables'
  | '2. Timeline & Deadline'
  | '3. Budget & Constraints'
  | '4. Content & Ownership'
  | 'P1 - Scope & Deliverables'
  | 'P2 - Timeline & Budget'
  | 'P3 - Content & Ownership'
  | 'P4 - Preferences & Edge Cases'
  | 'High: Scope & Deliverables'
  | 'High: Timeline & Budget'
  | 'Medium: Content & Ownership'
  | 'Low: Preferences';

export type QuoteSource = 'original' | 'reply';

export interface AuditItem {
  id: string;
  category: AuditCategory;
  requirement: string;
  status: RequirementStatus;
  verbatimQuote?: string;
  quoteSource?: QuoteSource;
  flaggedPhrase?: string;
  riskNote?: string;
  auditDimension?: string;
  demotedUnverified?: boolean;
  detectedByGuardrail?: boolean;
  manuallyAdjusted?: boolean;
}

export interface BriefSectionData {
  key: BriefSectionKey;
  title: string;
  content: string;
  editedByUser: boolean;
}

export type BriefSectionKey =
  | 'projectOverview'
  | 'confirmedScope'
  | 'featuresAndFunctionalities'
  | 'timelineAndMilestones'
  | 'responsibilities'
  | 'constraintsAndExclusions'
  | 'deliverables'
  | 'definitionOfDone';

export interface BriefSections {
  projectOverview: BriefSectionData;
  confirmedScope: BriefSectionData;
  featuresAndFunctionalities: BriefSectionData;
  timelineAndMilestones: BriefSectionData;
  responsibilities: BriefSectionData;
  constraintsAndExclusions: BriefSectionData;
  deliverables: BriefSectionData;
  definitionOfDone: BriefSectionData;
}

export interface ChecklistItem {
  id: string;
  label: string;
  completed: boolean;
  isToBeConfirmed: boolean;
  sourceCategory?: AuditCategory;
  editedByUser?: boolean;
}

export interface ClientQuestion {
  id: string;
  linkedAuditItemId?: string;
  priority: QuestionPriority;
  impactLabel?: QuestionImpactLabel;
  category: AuditCategory;
  question: string;
  reason: string;
  selected: boolean;
}

export interface GuardrailReport {
  verifiedQuoteCount: number;
  demotedUnverifiedCount: number;
  hallucinationsBlocked: number;
  injectedVagueTermsCount: number;
  detectedVagueTerms: string[];
}

export interface CategoryBreakdownEntry {
  category: AuditCategory;
  confirmed: number;
  unclear: number;
  missing: number;
  total: number;
}

export interface MissingDimensionAuditEntry {
  key: string;
  label: string;
  status: RequirementStatus;
  detail: string;
}

export interface MlRecommendation {
  id: string;
  priority: QuestionPriority;
  title: string;
  rationale: string;
  action: string;
}

export interface MlAnalysisReport {
  categoryBreakdown: CategoryBreakdownEntry[];
  ambiguityScore: number;
  ambiguityLevel: 'Low' | 'Moderate' | 'High';
  ambiguityExplanation: string;
  flaggedTerms: string[];
  missingDimensionsMatrix: MissingDimensionAuditEntry[];
  completenessBreakdown: {
    score: number;
    confirmedCount: number;
    unclearCount: number;
    missingCount: number;
    confirmedRatioPercent: number;
    summary: string;
    disclaimer: string;
  };
  recommendations: MlRecommendation[];
  methodologyNote: string;
}

export type MessageChannel = 'chat' | 'email';

export interface ChangeAuditEntry {
  id: string;
  fieldOrCategory: string;
  previousState: string;
  newState: string;
  evidenceQuote?: string;
}

export interface StructuredVersionDiff {
  fromVersion: number;
  toVersion: number;
  promotedToConfirmed: ChangeAuditEntry[];
  stillUnclear: Array<{
    id: string;
    category: AuditCategory;
    requirement: string;
    flaggedPhrase?: string;
  }>;
  stillMissing: Array<{
    id: string;
    category: AuditCategory;
    requirement: string;
  }>;
  remainingQuestionsCount: number;
}

export interface VersionHistoryEntry {
  fromVersion: number;
  toVersion: number;
  timestamp: string;
  replyExcerpt: string;
  previousScore?: number;
  nextScore?: number;
  changes: ChangeAuditEntry[];
}

export interface ClientReplyRecord {
  version: number;
  rawText: string;
  cleanedText: string;
  strippedFooter?: string;
  timestamp: string;
}

export interface BriefVersionRecord {
  id: string;
  briefId: string;
  userId: string;
  version: number;
  replyText: string;
  diff: ChangeAuditEntry[];
  session: BriefSessionState;
  createdAt: string;
}

export interface ReadinessSummary {
  score: number;
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  totalCount: number;
  riskTier: 'high' | 'partial' | 'ready';
  bannerMessage: string;
}

export interface BriefSessionState {
  id?: string;
  version: number;
  rawOriginalText: string;
  cleanedOriginalText: string;
  strippedOriginalFooter: string;
  projectTitle: string;
  clientName?: string;
  clientWhatsapp?: string;
  clientEmail?: string;
  clientReplies: ClientReplyRecord[];
  auditItems: AuditItem[];
  briefSections: BriefSections;
  checklist: ChecklistItem[];
  questions: ClientQuestion[];
  versionHistory: VersionHistoryEntry[];
  messageChannel: MessageChannel;
  emailSubject: string;
  hasUnsavedEdits: boolean;
  analyzedAt: string;
  guardrails?: GuardrailReport;
  mlAnalysis?: MlAnalysisReport;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  mobileNumber?: string;
  whatsappNumber?: string;
  emailVerified: boolean;
  mobileVerified?: boolean;
  whatsappVerified?: boolean;
  authProvider?: 'google' | 'otp';
  firebaseUid?: string;
  themePreference?: 'light' | 'dark';
  createdAt: string;
  updatedAt?: string;
}

export interface BriefSummary {
  id: string;
  projectTitle: string;
  version: number;
  clientName: string;
  clientWhatsapp: string;
  clientEmail: string;
  readinessScore: number;
  ambiguityScore?: number;
  status?: 'high_risk' | 'partial' | 'ready';
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  updatedAt: string;
  createdAt: string;
}

export type CommunicationChannel = 'whatsapp' | 'email';
export type CommunicationDirection = 'outbound' | 'inbound';
export type DeliveryStatus = 'Queued' | 'Sent' | 'Delivered' | 'Received' | 'Failed';

export interface CommunicationMessage {
  id: string;
  briefId: string;
  userId: string;
  direction: CommunicationDirection;
  channel: CommunicationChannel;
  sender: string;
  recipient: string;
  subject: string;
  body: string;
  status: DeliveryStatus;
  providerMessageId: string;
  errorMessage: string;
  createdAt: string;
  updatedAt: string;
}

export interface InboxMessage {
  id: string;
  channel: CommunicationChannel;
  senderAddress: string;
  senderName: string;
  subject: string;
  body: string;
  providerMessageId: string;
  status: 'unread' | 'converted' | 'archived';
  convertedBriefId?: string | null;
  createdAt: string;
}

export interface EnvVarCheck {
  key: string;
  configured: boolean;
  purpose: string;
}

export interface SystemConfigStatus {
  allConfigured: boolean;
  whatsappPaused: boolean;
  emailReady: boolean;
  smsOtpReady: boolean;
  twilioReady: boolean;
  firebaseReady: boolean;
  activeEmailProvider: 'gmail' | 'sendgrid' | 'none';
  sendGridReady: boolean;
  gmailReady: boolean;
  jwtReady: boolean;
  webhookBaseUrl: string;
  sendGridInboundWebhookUrl: string;
  variables: EnvVarCheck[];
}

export interface ApiBriefSectionsPayload {
  projectOverview: string;
  confirmedScope?: string;
  featuresAndFunctionalities?: string;
  confirmedDeliverables?: string;
  timelineAndMilestones: string;
  responsibilities: string;
  constraintsAndExclusions?: string;
  constraintsAndTechnical?: string;
  deliverables?: string;
  definitionOfDone: string;
}

export interface AnalysisApiResponse {
  isValidProjectRequest: boolean;
  validationMessage?: string;
  projectTitle: string;
  emailSubject: string;
  auditItems: AuditItem[];
  briefSections: ApiBriefSectionsPayload;
  checklist: Array<{
    label: string;
    isToBeConfirmed: boolean;
    sourceCategory: AuditCategory;
  }>;
  questions: Array<{
    linkedAuditItemId?: string;
    priority: QuestionPriority;
    impactLabel?: QuestionImpactLabel;
    category: AuditCategory;
    question: string;
    reason: string;
  }>;
  guardrails?: GuardrailReport;
  mlAnalysis?: MlAnalysisReport;
}

export interface ReanalysisApiResponse {
  isValidReply: boolean;
  validationMessage?: string;
  projectTitle: string;
  emailSubject: string;
  auditItems: AuditItem[];
  briefSections: ApiBriefSectionsPayload;
  checklist: Array<{
    label: string;
    isToBeConfirmed: boolean;
    sourceCategory: AuditCategory;
  }>;
  questions: Array<{
    linkedAuditItemId?: string;
    priority: QuestionPriority;
    impactLabel?: QuestionImpactLabel;
    category: AuditCategory;
    question: string;
    reason: string;
  }>;
  resolvedChanges: Array<{
    fieldOrCategory: string;
    previousState: string;
    newState: string;
    evidenceQuote?: string;
  }>;
  guardrails?: GuardrailReport;
  mlAnalysis?: MlAnalysisReport;
  structuredDiff?: StructuredVersionDiff;
}
