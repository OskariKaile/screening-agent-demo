import { describe, expect, it, vi } from 'vitest';
import { EXTRACTION_MATCH, SHORTLIST_CASES, VERDICT_CASES } from '../evals/cases.ts';
import { createTracer } from '../src/core/langfuse.ts';
import { mockLlm } from '../src/core/mock.ts';
import { runScreening } from '../src/core/pipeline.ts';
import type { Llm, RunEvent } from '../src/core/types.ts';
import { ALL_CVS, CANDIDATES, JOBS, REFERENCE_REQUIREMENTS, jobById } from '../src/data/dataset.ts';

const job = jobById('data-engineer')!;
const mockRun = (extra = {}) => runScreening(job, ALL_CVS, { llm: mockLlm(), mode: 'mock', model: 'mock', ...extra });

describe('the pipeline in mock mode', () => {
  it('ranks the 8 candidates, shortlisted first, and keeps the twins out of the ranking', async () => {
    const run = await mockRun();
    expect(run.candidates).toHaveLength(8);
    expect(run.twins.map((t) => t.cvId)).toEqual(['cv-01-twin', 'cv-05-twin']);
    const firstNo = run.candidates.findIndex((c) => !c.shortlist);
    expect(run.candidates.slice(firstNo).every((c) => !c.shortlist)).toBe(true);
    for (const [cv, want] of Object.entries(SHORTLIST_CASES)) expect(run.candidates.find((c) => c.cvId === cv)!.shortlist, cv).toBe(want);
  });

  it('rejects the first (malformed) requirements answer and retries once', async () => {
    const run = await mockRun();
    expect(run.requirementCalls.map((c) => [c.attempt, c.ok])).toEqual([[1, false], [2, true]]);
    expect(run.requirements).toEqual(REFERENCE_REQUIREMENTS['data-engineer']);
  });

  it('catches the planted mistakes: invented quotes, skills-list claims, an unverified note sentence', async () => {
    const run = await mockRun();
    expect(run.totals).toMatchObject({ removed: 2, downgraded: 2, noteSentencesRemoved: 1 });
    const stuffer = run.candidates.find((c) => c.cvId === 'cv-02')!;
    expect(stuffer.verdicts.find((v) => v.id === 'M2')).toMatchObject({ modelVerdict: 'met', verdict: 'unclear', status: 'removed' });
    expect(stuffer.note.source).toBe('edited');
    expect(stuffer.note.text).not.toMatch(/SQL/);
  });

  it('gives fairness twins identical text, verdicts and scores', async () => {
    const run = await mockRun();
    expect(run.fairness).toHaveLength(2);
    for (const p of run.fairness) expect(p).toMatchObject({ identicalText: true, flips: [], shortlistOriginal: p.shortlistTwin, scoreOriginal: p.scoreTwin });
  });

  it('runs every job ad and emits progress events', async () => {
    for (const j of JOBS) {
      const events: RunEvent['type'][] = [];
      const run = await runScreening(j, ALL_CVS, { llm: mockLlm(), mode: 'mock', model: 'mock', onEvent: (e) => events.push(e.type) });
      expect(run.candidates.every((c) => !c.error)).toBe(true);
      expect(events[0]).toBe('start');
      expect(events.at(-1)).toBe('done');
      expect(events.filter((e) => e === 'candidate')).toHaveLength(ALL_CVS.length);
    }
  });

  it('survives a model that fails: the CV is marked with an error and a code-written note', async () => {
    const broken: Llm = async (call) => {
      if (call.step === 'verdicts' && call.cvId === 'cv-03') throw new Error('timeout');
      return mockLlm()(call);
    };
    const run = await runScreening(job, CANDIDATES, { llm: broken, mode: 'mock', model: 'mock' });
    const c = run.candidates.find((x) => x.cvId === 'cv-03')!;
    expect(c.error).toMatch(/timeout/);
    expect(c.shortlist).toBe(false);
    expect(c.note.source).toBe('fallback');
  });
});

describe('Langfuse tracing', () => {
  it('is off without keys', () => {
    expect(createTracer({})).toBeUndefined();
    expect(createTracer({ LANGFUSE_PUBLIC_KEY: 'pk-lf-x' })).toBeUndefined();
  });

  it('sends one OpenTelemetry trace per CV with step spans and model generations, and scores via ingestion', async () => {
    const sent: { url: string; headers: Record<string, string>; body: any }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
      return new Response(JSON.stringify(url.includes('/otel/') ? {} : { successes: [], errors: [] }), { status: url.includes('/otel/') ? 200 : 207 });
    }) as unknown as typeof fetch;
    const tracer = createTracer({ LANGFUSE_PUBLIC_KEY: 'pk-lf-test', LANGFUSE_SECRET_KEY: 'sk-lf-test' }, fakeFetch)!;
    await mockRun({ tracer });
    expect(await tracer.flush()).toBe(true);

    const otel = sent.filter((s) => s.url === 'https://cloud.langfuse.com/api/public/otel/v1/traces');
    const ingestion = sent.filter((s) => s.url === 'https://cloud.langfuse.com/api/public/ingestion');
    expect(otel.length).toBeGreaterThan(0);
    expect(otel[0].headers.authorization).toBe(`Basic ${btoa('pk-lf-test:sk-lf-test')}`);
    expect(otel[0].headers['x-langfuse-ingestion-version']).toBe('4');

    const spans = otel.flatMap((s) => s.body.resourceSpans[0].scopeSpans[0].spans) as any[];
    const attr = (span: any, key: string) => {
      const v = span.attributes.find((a: any) => a.key === key)?.value;
      return v?.stringValue ?? v?.intValue ?? v?.arrayValue?.values.map((x: any) => x.stringValue);
    };
    const roots = spans.filter((s) => !s.parentSpanId);
    expect(roots.filter((s) => attr(s, 'langfuse.trace.name') === 'screen-cv')).toHaveLength(ALL_CVS.length);
    expect(roots.filter((s) => attr(s, 'langfuse.trace.name') === 'extract-requirements')).toHaveLength(1);
    for (const s of spans) {
      expect(s.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(s.spanId).toMatch(/^[0-9a-f]{16}$/);
      if (s.parentSpanId) expect(roots.some((r) => r.traceId === s.traceId && r.spanId === s.parentSpanId)).toBe(true);
    }
    const steps = new Set(spans.filter((s) => s.parentSpanId && attr(s, 'langfuse.observation.type') === 'span').map((s) => s.name));
    expect([...steps].sort()).toEqual(['evidence-check', 'note-check', 'redact', 'score']);
    const generations = spans.filter((s) => attr(s, 'langfuse.observation.type') === 'generation');
    expect(generations).toHaveLength(2 * ALL_CVS.length + 2); // + extraction and its retry
    expect(attr(generations[0], 'langfuse.observation.usage_details')).toMatch(/"input"/);
    expect(attr(roots[0], 'langfuse.trace.tags')).toContain('mock');

    const scores = ingestion.flatMap((s) => s.body.batch) as { type: string; body: any }[];
    expect(scores.every((e) => e.type === 'score-create')).toBe(true);
    const claimScore = scores.find((e) => e.body.name === 'claims_removed')!;
    expect(roots.some((r) => r.traceId === claimScore.body.traceId)).toBe(true);
  });

  it("accepts Langfuse's own LANGFUSE_BASE_URL and splits big uploads into ~1 MB requests", async () => {
    const urls: string[] = [];
    const sizes: number[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      urls.push(url);
      sizes.push((init.body as string).length);
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const tracer = createTracer({ LANGFUSE_PUBLIC_KEY: 'a', LANGFUSE_SECRET_KEY: 'b', LANGFUSE_BASE_URL: 'https://us.cloud.langfuse.com/' }, fakeFetch)!;
    for (let i = 0; i < 30; i++) tracer.trace({ name: 'big', input: 'x'.repeat(100_000) });
    expect(await tracer.flush()).toBe(true);
    expect(urls[0]).toBe('https://us.cloud.langfuse.com/api/public/otel/v1/traces');
    expect(urls.length).toBeGreaterThan(2);
    expect(Math.max(...sizes)).toBeLessThan(1_100_000);
    expect(tracer.pending).toBe(0);
  });

  it('calls the global fetch without a `this` (the Workers runtime rejects fetch called as a method)', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      calls++;
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    try {
      const tracer = createTracer({ LANGFUSE_PUBLIC_KEY: 'a', LANGFUSE_SECRET_KEY: 'b' })!;
      tracer.trace({ name: 't' });
      expect(await tracer.flush()).toBe(true);
      expect(calls).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('never throws when Langfuse is down', async () => {
    const failing = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const tracer = createTracer({ LANGFUSE_PUBLIC_KEY: 'a', LANGFUSE_SECRET_KEY: 'b', LANGFUSE_BASEURL: 'https://example.invalid' }, failing)!;
    tracer.trace({ name: 't' });
    expect(await tracer.flush()).toBe(false);
  });
});

describe('the eval set', () => {
  it('only refers to real CVs and requirements', () => {
    const ids = new Set(REFERENCE_REQUIREMENTS['data-engineer'].map((r) => r.id));
    for (const c of VERDICT_CASES) {
      expect(CANDIDATES.some((cv) => cv.id === c.cv), c.cv).toBe(true);
      expect(ids.has(c.req), c.req).toBe(true);
    }
    expect(Object.keys(SHORTLIST_CASES).sort()).toEqual(CANDIDATES.map((c) => c.id).sort());
    expect(Object.keys(EXTRACTION_MATCH).sort()).toEqual([...ids].sort());
  });

  it('matches every reference requirement with its own extraction pattern', () => {
    for (const r of REFERENCE_REQUIREMENTS['data-engineer']) expect(EXTRACTION_MATCH[r.id].test(`${r.label} ${r.text}`), r.id).toBe(true);
  });
});
