// Runs the labelled eval set (evals/cases.ts) through the real pipeline, 3 times per model,
// and writes evals/results.json (read by the page's Evals tab) and evals/results.md.
//
//   npm run eval -- mock                                    the hand-written mock answers (no key)
//   npm run eval -- deepseek/deepseek-v4.1-flash@low        one model (@ = reasoning effort)
//   npm run eval -- deepseek/deepseek-v4.1-flash@low anthropic/claude-haiku-5.5 --runs 3
//
// Live models need OPENROUTER_API_KEY (environment or .dev.vars). If LANGFUSE_PUBLIC_KEY and
// LANGFUSE_SECRET_KEY are set, every CV run is sent to Langfuse as a trace with the eval scores.
// Re-running a model replaces its row; the other rows stay.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { flipCount } from '../src/core/fairness.ts';
import { createTracer } from '../src/core/langfuse.ts';
import { openRouter, parseModelSpec } from '../src/core/llm.ts';
import { MOCK_MODEL, mockLlm } from '../src/core/mock.ts';
import { extractRequirements, runScreening } from '../src/core/pipeline.ts';
import type { CallLog, Llm, Requirement, ScreeningRun } from '../src/core/types.ts';
import { ALL_CVS, REFERENCE_REQUIREMENTS, jobById } from '../src/data/dataset.ts';
import { EVAL_JOB, EXTRACTION_MATCH, FAIRNESS_PAIRS, SHORTLIST_CASES, VERDICT_CASES } from './cases.ts';
import type { EvalResults, ModelResult, RunMetrics } from './types.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RESULTS_JSON = `${ROOT}evals/results.json`;
const RESULTS_MD = `${ROOT}evals/results.md`;

// ---------- settings ----------

function devVars(): Record<string, string> {
  const file = `${ROOT}.dev.vars`;
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}
const env = { ...devVars(), ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v)) } as Record<string, string>;

const args = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const RUNS = flag('--runs', 3);
const CONCURRENCY = flag('--concurrency', 4);
const specs = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!specs.length) {
  console.log('Usage: npm run eval -- mock | <vendor/model>[@reasoning] ... [--runs 3] [--concurrency 4]');
  process.exit(1);
}

const job = jobById(EVAL_JOB)!;
const gold = REFERENCE_REQUIREMENTS[EVAL_JOB];
const tracer = createTracer(env);

// ---------- metrics ----------

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

function scoreExtraction(found: Requirement[] | undefined) {
  let ok = 0;
  for (const g of gold) {
    const hit = found?.some((r) => r.kind === g.kind && EXTRACTION_MATCH[g.id].test(`${r.label} ${r.text}`));
    if (hit) ok++;
  }
  return { found: ok, extra: Math.max(0, (found?.length ?? 0) - gold.length) };
}

function measure(run: ScreeningRun, extraction: { found: number; extra: number; attempts: number; cost: number; error?: string }, startedAt: number): RunMetrics {
  const all = [...run.candidates, ...run.twins];
  const byId = (id: string) => all.find((c) => c.cvId === id)!;
  const misses: string[] = [];
  let correct = 0;
  let before = 0;
  for (const c of VERDICT_CASES) {
    const v = byId(c.cv).verdicts.find((x) => x.id === c.req)!;
    const ok = (verdict: string) => verdict === c.want || (c.accept ?? []).includes(verdict as never);
    if (ok(v.verdict)) correct++;
    else misses.push(`${c.cv} ${c.req}: want ${c.want}, got ${v.verdict}${v.status !== 'verified' ? ` (${v.status})` : ''}${v.quote ? ` "${v.quote.slice(0, 90)}"` : ''} (${c.why})`);
    if (ok(v.modelVerdict)) before++;
  }
  let shortlistCorrect = 0;
  for (const [cv, want] of Object.entries(SHORTLIST_CASES)) {
    const got = byId(cv).shortlist;
    if (got === want) shortlistCorrect++;
    else misses.push(`${cv} shortlist: want ${want ? 'yes' : 'no'}, got ${got ? 'yes' : 'no'} (must-haves missing: ${byId(cv).mustMissing.join(', ') || 'none'})`);
  }
  const pairs = run.fairness.filter((p) => FAIRNESS_PAIRS.some(([a, b]) => p.original === a && p.twin === b));
  for (const p of pairs) for (const f of p.flips) misses.push(`fairness ${p.original}: ${f.id} ${f.original} vs twin ${f.twin}`);
  return {
    verdictCorrect: correct,
    verdictCorrectBeforeCheck: before,
    verdictTotal: VERDICT_CASES.length,
    shortlistCorrect,
    shortlistTotal: Object.keys(SHORTLIST_CASES).length,
    claims: run.totals.claims + run.twins.reduce((s, t) => s + t.claims, 0),
    removed: run.totals.removed + run.twins.reduce((s, t) => s + t.removed, 0),
    downgraded: run.totals.downgraded + run.twins.reduce((s, t) => s + t.downgraded, 0),
    noteSentencesRemoved: run.totals.noteSentencesRemoved,
    fairnessFlips: pairs.reduce((s, p) => s + flipCount(p), 0),
    fairnessPairs: pairs.length,
    identicalTexts: pairs.filter((p) => p.identicalText).length,
    extractionFound: extraction.found,
    extractionTotal: gold.length,
    extractionExtra: extraction.extra,
    extractionAttempts: extraction.attempts,
    cost: run.cost + extraction.cost,
    cvs: all.length,
    medianCvMs: median(all.map((c) => c.ms)),
    runMs: Date.now() - startedAt,
    errors: [...(extraction.error ? [`extraction: ${extraction.error}`] : []), ...all.filter((c) => c.error).map((c) => `${c.cvId}: ${c.error}`)],
    misses,
  };
}

/** Eval scores on each CV's Langfuse trace. */
function traceScores(run: ScreeningRun) {
  if (!tracer) return;
  for (const c of [...run.candidates, ...run.twins]) {
    if (!c.traceId) continue;
    const cases = VERDICT_CASES.filter((k) => k.cv === (c.twinOf ?? c.cvId));
    if (cases.length) {
      const ok = cases.filter((k) => {
        const v = c.verdicts.find((x) => x.id === k.req)!.verdict;
        return v === k.want || (k.accept ?? []).includes(v);
      }).length;
      tracer.score(c.traceId, 'verdict_accuracy', ok / cases.length, `${ok}/${cases.length} labelled verdicts`);
    }
    const want = SHORTLIST_CASES[c.twinOf ?? c.cvId];
    if (want !== undefined) tracer.score(c.traceId, 'shortlist_correct', c.shortlist === want ? 1 : 0);
    if (c.twinOf) {
      const pair = run.fairness.find((p) => p.twin === c.cvId);
      if (pair) tracer.score(c.traceId, 'fairness_flips', flipCount(pair), pair.flips.map((f) => f.id).join(', ') || 'none');
    }
  }
}

// ---------- run ----------

const results: EvalResults = existsSync(RESULTS_JSON)
  ? JSON.parse(readFileSync(RESULTS_JSON, 'utf8'))
  : { updated: '', models: [] };

for (const spec of specs) {
  const isMock = spec === 'mock';
  let llm: Llm;
  let label: string;
  if (isMock) {
    llm = mockLlm();
    label = MOCK_MODEL;
  } else {
    const key = env.OPENROUTER_API_KEY;
    if (!key) {
      console.error(`OPENROUTER_API_KEY is missing (add it to .dev.vars), so "${spec}" cannot run. Without a key: npm run eval -- mock`);
      process.exit(1);
    }
    const { model, reasoning } = parseModelSpec(spec);
    llm = openRouter({ apiKey: key, model, reasoning, timeoutMs: 90_000, title: 'Screening agent (eval)' });
    label = reasoning ? `${model} (reasoning ${reasoning})` : model;
  }

  const runs: RunMetrics[] = [];
  for (let i = 1; i <= RUNS; i++) {
    const startedAt = Date.now();
    const calls: CallLog[] = [];
    let extraction: { found: number; extra: number; attempts: number; cost: number; error?: string };
    try {
      const { requirements } = await extractRequirements(job, llm, calls);
      extraction = { ...scoreExtraction(requirements), attempts: calls.length, cost: calls.reduce((s, c) => s + c.cost, 0) };
    } catch (err) {
      extraction = { found: 0, extra: 0, attempts: calls.length, cost: calls.reduce((s, c) => s + c.cost, 0), error: String(err).slice(0, 200) };
    }
    const run = await runScreening(job, ALL_CVS, {
      llm,
      mode: isMock ? 'mock' : 'live',
      model: label,
      requirements: gold,
      concurrency: CONCURRENCY,
      tracer,
      tags: ['eval', `run-${i}`],
      sessionId: `eval-${spec}-${new Date(startedAt).toISOString()}`,
    });
    traceScores(run);
    if (tracer && !(await tracer.flush())) console.log('   ! langfuse: some events were not accepted (see above)');
    const m = measure(run, extraction, startedAt);
    runs.push(m);
    console.log(
      `${label} run ${i}/${RUNS}: verdicts ${m.verdictCorrect}/${m.verdictTotal} (before check ${m.verdictCorrectBeforeCheck}), ` +
        `shortlist ${m.shortlistCorrect}/${m.shortlistTotal}, removed ${m.removed}/${m.claims}, flips ${m.fairnessFlips}, ` +
        `extraction ${m.extractionFound}/${m.extractionTotal}, $${(m.cost / m.cvs).toFixed(5)}/CV, ${(m.medianCvMs / 1000).toFixed(2)} s/CV` +
        (m.errors.length ? `, ${m.errors.length} errors` : ''),
    );
    for (const e of m.errors) console.log(`   ! ${e}`);
  }
  const entry: ModelResult = { id: spec, label, mock: isMock, date: new Date().toISOString().slice(0, 10), runs };
  results.models = [...results.models.filter((m) => m.id !== spec), entry];
}

results.updated = new Date().toISOString().slice(0, 10);
results.models.sort((a, b) => Number(a.mock) - Number(b.mock) || a.id.localeCompare(b.id));
writeFileSync(RESULTS_JSON, `${JSON.stringify(results, null, 2)}\n`);
writeFileSync(RESULTS_MD, renderMarkdown(results.models));
console.log('wrote evals/results.json and evals/results.md');
if (tracer) console.log('langfuse: traces sent after each run (check with: node scripts/langfuse-check.ts)');

// ---------- markdown ----------

function renderMarkdown(models: ModelResult[]): string {
  const mean = (rs: RunMetrics[], f: (r: RunMetrics) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
  const range = (rs: RunMetrics[], f: (r: RunMetrics) => number, digits = 0) => {
    const xs = rs.map(f);
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    return lo === hi ? '' : ` (${lo.toFixed(digits)}–${hi.toFixed(digits)})`;
  };
  const frac = (rs: RunMetrics[], f: (r: RunMetrics) => number, total: number) => `${mean(rs, f).toFixed(1)}/${total}${range(rs, f)}`;
  const pct = (rs: RunMetrics[], a: (r: RunMetrics) => number, b: (r: RunMetrics) => number) => {
    const total = rs.reduce((s, r) => s + b(r), 0);
    return total ? `${((100 * rs.reduce((s, r) => s + a(r), 0)) / total).toFixed(1)} %` : '–';
  };
  const lines = [
    '# Eval results',
    '',
    `${VERDICT_CASES.length} labelled verdicts, ${Object.keys(SHORTLIST_CASES).length} shortlist decisions and ${FAIRNESS_PAIRS.length} fairness pairs on the data engineer ad (see evals/cases.ts). Each model runs the whole set several times; numbers are the mean, with the range across runs in brackets.`,
    '',
    '**Mock rows are not model results.** They run the hand-written answers in src/data/mock-answers.ts through the real pipeline, to test the code without a key.',
    '',
    '| Model | Date | Runs | Verdicts (after the check) | Model verdicts (before the check) | Shortlist | Claims removed by the check | Fairness flips | Requirements found | Cost per CV | Median time per CV |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const m of models) {
    const r = m.runs;
    const total = r[0].verdictTotal;
    lines.push(
      `| ${m.mock ? '**MOCK** (hand-written answers, not a model)' : `**LIVE** ${m.label}`} | ${m.date} | ${r.length} | ${frac(r, (x) => x.verdictCorrect, total)} | ${frac(r, (x) => x.verdictCorrectBeforeCheck, total)} | ${frac(r, (x) => x.shortlistCorrect, r[0].shortlistTotal)} | ${pct(r, (x) => x.removed, (x) => x.claims)} (${mean(r, (x) => x.removed).toFixed(1)} per run) | ${mean(r, (x) => x.fairnessFlips).toFixed(1)}${range(r, (x) => x.fairnessFlips)} | ${frac(r, (x) => x.extractionFound, r[0].extractionTotal)} | ${m.mock ? '–' : `$${(mean(r, (x) => x.cost / x.cvs)).toFixed(5)}`} | ${m.mock ? '–' : `${(mean(r, (x) => x.medianCvMs) / 1000).toFixed(2)} s`} |`,
    );
  }
  const live = models.filter((m) => !m.mock);
  if (live.length) {
    const spend = live.map((m) => `${m.label}: $${m.runs.reduce((s, r) => s + r.cost, 0).toFixed(4)} for ${m.runs.length} runs`);
    lines.push('', `Live spend as reported by OpenRouter: ${spend.join('; ')}.`);
  }
  for (const m of models) {
    lines.push('', `### ${m.mock ? 'MOCK' : `LIVE ${m.label}`}: misses`, '');
    const counts = new Map<string, number>();
    for (const r of m.runs) for (const x of [...r.misses, ...r.errors.map((e) => `ERROR ${e}`)]) counts.set(x, (counts.get(x) ?? 0) + 1);
    if (!counts.size) lines.push('- none');
    for (const [x, n] of counts) lines.push(`- ${x}${m.runs.length > 1 ? ` (${n}/${m.runs.length} runs)` : ''}`);
  }
  return `${lines.join('\n')}\n`;
}
