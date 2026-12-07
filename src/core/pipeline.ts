// The screening pipeline. The same function runs in the browser (mock mode), in the Worker
// (live mode) and in the eval runner, so what the page shows is what the evals measure.
//
//   job ad ──► LLM: requirements (JSON, zod, retry once)
//   each CV ─► redact (code) ──► LLM: verdict + verbatim quote per requirement (JSON, zod)
//          ──► evidence check (code) ──► score + shortlist (code)
//          ──► LLM: short note from verified evidence only ──► note check (code)
//   twins  ──► fairness comparison (code)

import { checkEvidence } from './evidence.ts';
import { compareAll } from './fairness.ts';
import type { SpanInput, Tracer } from './langfuse.ts';
import { checkNote, fallbackNote } from './note-check.ts';
import { noteMessages, requirementsMessages, verdictsMessages } from './prompts.ts';
import { redact } from './redact.ts';
import { NoteAnswer, RequirementsAnswer, VerdictsAnswer, askJson, toRequirements } from './schemas.ts';
import { rank, scoreCandidate } from './score.ts';
import type { CallLog, CallRecord, CandidateResult, CvInput, Job, Llm, NoteResult, RawVerdict, Requirement, RunEvent, ScreeningRun } from './types.ts';

export interface RunOptions {
  llm: Llm;
  mode: 'mock' | 'live';
  /** model name for display and traces */
  model: string;
  concurrency?: number;
  /** skip the extraction step and use these requirements (the eval does this) */
  requirements?: Requirement[];
  onEvent?: (e: RunEvent) => void;
  tracer?: Tracer;
  tags?: string[];
  sessionId?: string;
}

// Reasoning tokens count against max_tokens, and a cut-off answer comes back empty. The first
// live eval had DeepSeek V4.1 Flash run out at 4000 on two verdict calls, hence 12000: you only
// pay for the tokens actually used.
const TOKENS = { requirements: 4000, verdicts: 12000, note: 3000 };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export async function extractRequirements(
  job: Job,
  llm: Llm,
  calls: CallLog[] = [],
  record?: (r: CallRecord) => void,
): Promise<{ requirements: Requirement[]; dropped: string[] }> {
  const answer = await askJson(
    llm,
    { step: 'requirements', messages: requirementsMessages(job), maxTokens: TOKENS.requirements, jobId: job.id },
    RequirementsAnswer,
    calls,
    record,
  );
  return toRequirements(answer);
}

/** Screen one CV against the requirements. Never throws: a failed model call becomes `error`. */
export async function screenCv(job: Job, cv: CvInput, requirements: Requirement[], opts: RunOptions): Promise<CandidateResult> {
  const started = Date.now();
  const calls: CallLog[] = [];
  const records: CallRecord[] = [];
  const spans: SpanInput[] = [];
  const record = (r: CallRecord) => records.push(r);
  let error: string | undefined;

  let t = Date.now();
  const red = redact(cv.text, cv.label);
  spans.push({ name: 'redact', startTime: t, endTime: Date.now(), output: red.counts });

  let raw: RawVerdict[] = [];
  try {
    const answer = await askJson(
      opts.llm,
      { step: 'verdicts', messages: verdictsMessages(job, requirements, red.text), maxTokens: TOKENS.verdicts, jobId: job.id, cvId: cv.id },
      VerdictsAnswer,
      calls,
      record,
    );
    raw = answer.verdicts;
  } catch (err) {
    error = `The verdict step failed: ${String(err).slice(0, 200)}`;
  }

  t = Date.now();
  const evidence = checkEvidence(raw, requirements, red.text);
  spans.push({
    name: 'evidence-check',
    startTime: t,
    endTime: Date.now(),
    input: raw,
    output: {
      claims: evidence.claims,
      removed: evidence.removed,
      downgraded: evidence.downgraded,
      dropped: evidence.verdicts.filter((v) => v.status === 'removed' || v.status === 'listed_only').map((v) => ({ id: v.id, quote: v.quote, reason: v.reason })),
    },
  });

  t = Date.now();
  const score = scoreCandidate(requirements, evidence.verdicts);
  spans.push({ name: 'score', startTime: t, endTime: Date.now(), output: score });

  let note: NoteResult;
  if (error) {
    note = { text: fallbackNote(requirements, evidence.verdicts, score), source: 'fallback', removed: [], claimsRejected: [] };
  } else {
    try {
      const answer = await askJson(
        opts.llm,
        { step: 'note', messages: noteMessages(cv.label, requirements, evidence.verdicts, score), maxTokens: TOKENS.note, jobId: job.id, cvId: cv.id },
        NoteAnswer,
        calls,
        record,
      );
      t = Date.now();
      note = checkNote(answer, requirements, evidence.verdicts, score);
      spans.push({ name: 'note-check', startTime: t, endTime: Date.now(), input: answer, output: note });
    } catch {
      note = { text: fallbackNote(requirements, evidence.verdicts, score), source: 'fallback', removed: [], claimsRejected: [] };
    }
  }

  const result: CandidateResult = {
    cvId: cv.id,
    label: cv.label,
    profile: cv.profile,
    twinOf: cv.twinOf,
    swapped: cv.swapped,
    redactedText: red.text,
    redactions: red.counts as Record<string, number>,
    verdicts: evidence.verdicts,
    claims: evidence.claims,
    removed: evidence.removed,
    downgraded: evidence.downgraded,
    ...score,
    note,
    calls,
    ms: Date.now() - started,
    cost: sum(calls.map((c) => c.cost)),
    error,
  };

  if (opts.tracer) {
    const traceId = opts.tracer.trace({
      name: 'screen-cv',
      startTime: started,
      sessionId: opts.sessionId,
      tags: [opts.mode, job.id, ...(cv.twinOf ? ['fairness-twin'] : []), ...(opts.tags ?? [])],
      input: { job: job.id, candidate: cv.label, cv: cv.id },
      output: { score: result.score, shortlist: result.shortlist, note: note.text },
      metadata: { model: opts.model, removed: result.removed, downgraded: result.downgraded, error },
    });
    for (const s of spans) opts.tracer.span(traceId, s);
    for (const r of records) opts.tracer.generation(traceId, r);
    opts.tracer.score(traceId, 'claims_removed', result.removed);
    opts.tracer.score(traceId, 'score', result.score);
    result.traceId = traceId;
  }
  return result;
}

/** Run `fn` over `items` with at most `n` running at once, keeping the order. */
export async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const k = next++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

export async function runScreening(job: Job, cvs: CvInput[], opts: RunOptions): Promise<ScreeningRun> {
  const started = Date.now();
  const emit = (e: RunEvent) => opts.onEvent?.(e);
  const sessionId = opts.sessionId ?? `${job.id}-${new Date(started).toISOString()}`;
  emit({ type: 'start', jobId: job.id, mode: opts.mode, model: opts.model, cvs: cvs.length });

  const requirementCalls: CallLog[] = [];
  let requirements = opts.requirements;
  let droppedRequirements: string[] = [];
  if (!requirements) {
    const records: CallRecord[] = [];
    const t = Date.now();
    try {
      ({ requirements, dropped: droppedRequirements } = await extractRequirements(job, opts.llm, requirementCalls, (r) => records.push(r)));
    } finally {
      if (opts.tracer) {
        const traceId = opts.tracer.trace({
          name: 'extract-requirements',
          startTime: t,
          sessionId,
          tags: [opts.mode, job.id, ...(opts.tags ?? [])],
          input: { job: job.id },
          output: requirements,
          metadata: { model: opts.model, attempts: requirementCalls.length, dropped: droppedRequirements },
        });
        for (const r of records) opts.tracer.generation(traceId, r);
      }
    }
  }
  emit({ type: 'requirements', requirements, calls: requirementCalls });

  let done = 0;
  const results = await pool(cvs, opts.concurrency ?? 4, async (cv) => {
    const r = await screenCv(job, cv, requirements!, { ...opts, sessionId });
    emit({ type: 'candidate', cvId: cv.id, label: cv.label, done: ++done, total: cvs.length });
    return r;
  });

  const candidates = rank(results.filter((r) => !r.twinOf));
  const twins = results.filter((r) => r.twinOf);
  const run: ScreeningRun = {
    jobId: job.id,
    mode: opts.mode,
    model: opts.model,
    startedAt: new Date(started).toISOString(),
    ms: Date.now() - started,
    cost: sum(requirementCalls.map((c) => c.cost)) + sum(results.map((r) => r.cost)),
    requirements,
    droppedRequirements,
    requirementCalls,
    candidates,
    twins,
    fairness: compareAll(candidates, twins),
    totals: {
      claims: sum(candidates.map((c) => c.claims)),
      removed: sum(candidates.map((c) => c.removed)),
      downgraded: sum(candidates.map((c) => c.downgraded)),
      noteSentencesRemoved: sum(candidates.map((c) => c.note.removed.length)),
    },
  };
  emit({ type: 'done', run });
  return run;
}
