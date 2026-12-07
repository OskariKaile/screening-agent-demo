// The latest eval results (evals/results.json, written by `npm run eval`).

import resultsJson from '../../../evals/results.json';
import { FAIRNESS_PAIRS, SHORTLIST_CASES, VERDICT_CASES } from '../../../evals/cases.ts';
import type { EvalResults, ModelResult, RunMetrics } from '../../../evals/types.ts';
import { DEFAULT_MODEL } from '../../core/llm.ts';
import { Badge, Card, CardHeader } from './ui.tsx';

const results = resultsJson as EvalResults;

const mean = (rs: RunMetrics[], f: (r: RunMetrics) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
const num = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const frac = (rs: RunMetrics[], f: (r: RunMetrics) => number, total: number) => `${num(mean(rs, f))}/${total}`;
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)} %` : '–');

function metrics(m: ModelResult) {
  const r = m.runs;
  return [
    ['Verdicts right', frac(r, (x) => x.verdictCorrect, r[0].verdictTotal)],
    ['…before the quote check', frac(r, (x) => x.verdictCorrectBeforeCheck, r[0].verdictTotal)],
    ['Shortlist right', frac(r, (x) => x.shortlistCorrect, r[0].shortlistTotal)],
    ['Claims removed', pct(mean(r, (x) => x.removed), mean(r, (x) => x.claims))],
    ['Twin flips per run', num(mean(r, (x) => x.fairnessFlips))],
    ['Requirements found', frac(r, (x) => x.extractionFound, r[0].extractionTotal)],
    ['Cost per CV', m.mock ? '–' : `$${mean(r, (x) => x.cost / x.cvs).toFixed(4)}`],
    ['Time per CV', m.mock ? '–' : `${(mean(r, (x) => x.medianCvMs) / 1000).toFixed(1)} s`],
  ] as const;
}

const shortName = (m: ModelResult) => (m.mock ? 'Mock answers' : m.label.replace(/^[^/]+\//, ''));

/** The one eval number for the trust strip: the default model's verdict score, else the mock's. */
export function headlineEval(): { text: string; detail: string } | null {
  const pick = results.models.find((m) => !m.mock && m.id.startsWith(DEFAULT_MODEL)) ?? results.models.find((m) => !m.mock) ?? results.models.find((m) => m.mock);
  if (!pick) return null;
  const r = pick.runs;
  return {
    text: `Eval: ${frac(r, (x) => x.verdictCorrect, r[0].verdictTotal)} verdicts right`,
    detail: pick.mock ? 'mock answers' : `${shortName(pick).replace(/ \(.*\)$/, '')}, ${r.length} runs`,
  };
}

export function Evals() {
  const models = results.models;
  const misses = (m: ModelResult) => {
    const counts = new Map<string, number>();
    for (const r of m.runs) for (const x of [...r.misses, ...r.errors.map((e) => `ERROR ${e}`)]) counts.set(x, (counts.get(x) ?? 0) + 1);
    return [...counts];
  };
  return (
    <div className="space-y-4">
      <p className="intro">
        {VERDICT_CASES.length} labelled verdicts, {Object.keys(SHORTLIST_CASES).length} shortlist decisions and {FAIRNESS_PAIRS.length} twin pairs. Each
        model runs the whole set 3 times; numbers are averages.
      </p>

      {!models.length && <p className="muted">No results yet. Run <code>npm run eval -- mock</code>.</p>}

      {models.length > 0 && (
        <Card label="Results">
          <CardHeader title="Results" right={<span className="faint small">{results.updated}</span>} />
          <div className="hidden md:block">
            <table className="tbl">
              <thead>
                <tr>
                  <th />
                  {models.map((m) => (
                    <th key={m.id}>
                      <span className="tbl__model">{shortName(m)}</span>
                      {m.mock ? <Badge tone="amber" dashed>mock</Badge> : <Badge tone="cyan">live</Badge>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {metrics(models[0]).map(([k], i) => (
                  <tr key={k}>
                    <td className="faint">{k}</td>
                    {models.map((m) => (
                      <td key={m.id} className="num">{metrics(m)[i][1]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-5 md:hidden">
            {models.map((m) => (
              <div key={m.id}>
                <p className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="bright">{shortName(m)}</span>
                  {m.mock ? <Badge tone="amber" dashed>mock</Badge> : <Badge tone="cyan">live</Badge>}
                </p>
                <dl className="hud__list">
                  {metrics(m).map(([k, v]) => (
                    <div key={k}>
                      <dt className="dt-plain">{k}</dt>
                      <dd className="bright">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <p className="small muted mt-3">Mock rows run hand-written answers through the real code. They test the code, not a model.</p>
        </Card>
      )}

      {models.length > 0 && (
        <details className="hud drawer">
          <summary>
            <span className="drawer__label">What the models got wrong</span>
          </summary>
          <div className="mt-3 space-y-4">
            {models.map((m) => (
              <div key={m.id}>
                <p className="bright mb-1">{shortName(m)}</p>
                <ul className="space-y-1 small muted" style={{ overflowWrap: 'anywhere' }}>
                  {misses(m).map(([x, n]) => (
                    <li key={x}>
                      <span style={{ color: 'var(--amber)' }}>› </span>
                      {x}
                      {m.runs.length > 1 && <span className="faint"> ({n}/{m.runs.length} runs)</span>}
                    </li>
                  ))}
                  {!misses(m).length && <li>nothing</li>}
                </ul>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
