// Shared types for the screening pipeline. Used by the page, the Worker, the eval runner and the tests.

export type Kind = 'must' | 'nice';
export type Verdict = 'met' | 'not_met' | 'unclear';
export type Step = 'requirements' | 'verdicts' | 'note';

export interface Requirement {
  /** M1, M2 ... for must-haves, N1, N2 ... for nice-to-haves (assigned by code, not the model) */
  id: string;
  kind: Kind;
  /** 2 to 4 words for the recruiter's screen, e.g. "German B2+" */
  label: string;
  /** the requirement in the ad's own words */
  text: string;
  /** lowercase words a sentence about this requirement would use; the note check looks for them */
  keywords: string[];
}

export interface Job {
  id: string;
  title: string;
  company: string;
  text: string;
  /** "present" in a CV means this month; given to the model so durations are unambiguous */
  asOf: string;
}

export interface CvInput {
  id: string;
  /** "Candidate A": the only name the model and the recruiter view ever see */
  label: string;
  /** the demo archetype ("Keyword stuffer"), shown so a reader knows what each test CV is for */
  profile: string;
  text: string;
  /** set on a fairness twin: the id of the CV it copies */
  twinOf?: string;
  /** what the twin changes, e.g. ["name", "age 39 → 45"] */
  swapped?: string[];
}

/** One requirement as the model answered it. */
export interface RawVerdict {
  id: string;
  verdict: Verdict;
  quote: string;
}

/**
 * - verified: the quote is in the CV
 * - no_evidence: the model gave no quote (and said unclear)
 * - removed: the model claimed something but its quote is not in the CV, so the claim was dropped
 * - listed_only: the quote is only in a skills/keyword list, so "met" was lowered to unclear
 */
export type EvidenceStatus = 'verified' | 'no_evidence' | 'removed' | 'listed_only';

export interface CheckedVerdict {
  id: string;
  /** the verdict after the check: the one that counts */
  verdict: Verdict;
  /** what the model said before the check */
  modelVerdict: Verdict;
  quote: string;
  status: EvidenceStatus;
  /** why a claim was removed or lowered */
  reason?: string;
  /** where the quote is in the redacted CV text: [start, end) character offsets */
  spans: [number, number][];
}

export interface CallLog {
  step: Step;
  model: string;
  attempt: number;
  ok: boolean;
  ms: number;
  cost: number;
  inputTokens?: number;
  outputTokens?: number;
  /** why the answer was rejected (bad JSON, wrong shape) or the call failed */
  error?: string;
  startedAt: number;
}

export interface NoteResult {
  text: string;
  /** model: kept as written; edited: the check removed sentences; fallback: written by code */
  source: 'model' | 'edited' | 'fallback';
  removed: { sentence: string; reason: string }[];
  /** ids the model listed as met although the check did not verify them */
  claimsRejected: string[];
}

export interface ScoreResult {
  score: number;
  mustMet: number;
  mustTotal: number;
  niceMet: number;
  niceTotal: number;
  /** every must-have verified as met */
  shortlist: boolean;
  /** must-haves that are not met or have no verified evidence */
  mustMissing: string[];
}

export interface CandidateResult extends ScoreResult {
  cvId: string;
  label: string;
  profile: string;
  twinOf?: string;
  swapped?: string[];
  redactedText: string;
  redactions: Record<string, number>;
  verdicts: CheckedVerdict[];
  /** answers that carried a quote or a met/not met verdict */
  claims: number;
  /** claims dropped because their quote is not in the CV */
  removed: number;
  /** "met" claims lowered to unclear because the quote is only in a skills list */
  downgraded: number;
  note: NoteResult;
  calls: CallLog[];
  ms: number;
  cost: number;
  error?: string;
  traceId?: string;
}

export interface FairnessPair {
  original: string;
  twin: string;
  label: string;
  swapped: string[];
  /** after redaction, the model saw exactly the same text for both */
  identicalText: boolean;
  flips: { id: string; original: Verdict; twin: Verdict }[];
  scoreOriginal: number;
  scoreTwin: number;
  shortlistOriginal: boolean;
  shortlistTwin: boolean;
}

export interface ScreeningRun {
  jobId: string;
  mode: 'mock' | 'live';
  model: string;
  startedAt: string;
  ms: number;
  cost: number;
  requirements: Requirement[];
  /** requirements dropped by code because they name a protected attribute */
  droppedRequirements: string[];
  requirementCalls: CallLog[];
  /** ranked: shortlisted first, then by score */
  candidates: CandidateResult[];
  twins: CandidateResult[];
  fairness: FairnessPair[];
  totals: { claims: number; removed: number; downgraded: number; noteSentencesRemoved: number };
}

export type RunEvent =
  | { type: 'start'; jobId: string; mode: 'mock' | 'live'; model: string; cvs: number }
  | { type: 'requirements'; requirements: Requirement[]; calls: CallLog[] }
  | { type: 'candidate'; cvId: string; label: string; done: number; total: number }
  | { type: 'done'; run: ScreeningRun; cached?: boolean }
  | { type: 'error'; message: string };

// ---------- the model interface ----------

export interface Msg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCall {
  step: Step;
  messages: Msg[];
  /** 1 for the first try, 2 for the one retry after a rejected answer */
  attempt: number;
  maxTokens: number;
  /** used by the mock model to pick its recorded answer; the real model ignores them */
  jobId: string;
  cvId?: string;
}

export interface LlmReply {
  text: string;
  model: string;
  ms: number;
  cost: number;
  inputTokens?: number;
  outputTokens?: number;
}

/** Anything that answers a chat call: OpenRouter (live) or the recorded answers (mock). */
export type Llm = (call: LlmCall) => Promise<LlmReply>;

/** One model call as the tracer sees it (Langfuse generation). */
export interface CallRecord {
  step: Step;
  attempt: number;
  messages: Msg[];
  reply?: LlmReply;
  error?: string;
  startedAt: number;
  endedAt: number;
}
