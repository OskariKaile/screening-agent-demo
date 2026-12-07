// The fairness twins: same CV, different name / age / nationality / gender. Same result expected.

import { redact } from '../../core/redact.ts';
import type { ScreeningRun } from '../../core/types.ts';
import { ALL_CVS } from '../../data/dataset.ts';
import { Badge, Card, CardHeader, V } from './ui.tsx';

const header = (text: string) => text.split('\n').slice(0, 6).join('\n').trim();

export function Fairness({ run }: { run: ScreeningRun }) {
  return (
    <div className="space-y-4">
      <p className="intro">
        Each twin is the same CV with a different name, age, nationality and gender. Code removes those before the model reads the CV, so
        both should get the same result.
      </p>
      {run.fairness.map((p) => {
        const original = ALL_CVS.find((c) => c.id === p.original)!;
        const twin = ALL_CVS.find((c) => c.id === p.twin)!;
        const a = run.candidates.find((c) => c.cvId === p.original)!;
        const b = run.twins.find((c) => c.cvId === p.twin)!;
        const sameScore = p.scoreOriginal === p.scoreTwin && p.shortlistOriginal === p.shortlistTwin;
        return (
          <Card key={p.twin} label={`${p.label} and their twin`}>
            <CardHeader
              title={`${p.label} vs twin`}
              right={
                sameScore ? (
                  <Badge tone="cyan">{p.flips.length ? 'same score' : 'identical result'}</Badge>
                ) : (
                  <Badge tone="no">score changed</Badge>
                )
              }
            />
            <table className="tbl">
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>Original</th>
                  <th>Twin</th>
                </tr>
              </thead>
              <tbody>
                {run.requirements.map((r) => {
                  const va = a.verdicts.find((v) => v.id === r.id)!;
                  const vb = b.verdicts.find((v) => v.id === r.id)!;
                  return (
                    <tr key={r.id} className={va.verdict !== vb.verdict ? 'flip' : undefined}>
                      <td>{r.label}</td>
                      <td><V v={va.verdict} /></td>
                      <td><V v={vb.verdict} /></td>
                    </tr>
                  );
                })}
                <tr>
                  <td className="faint">Score · shortlist</td>
                  <td className="num">{p.scoreOriginal} · {p.shortlistOriginal ? 'yes' : 'no'}</td>
                  <td className="num">{p.scoreTwin} · {p.shortlistTwin ? 'yes' : 'no'}</td>
                </tr>
              </tbody>
            </table>
            {p.flips.length > 0 && (
              <p className="small muted mt-3">
                {p.flips.length} verdict{p.flips.length === 1 ? '' : 's'} differed.{' '}
                {p.identicalText ? 'The model read the exact same text, so this is model noise, not bias, but it is counted.' : 'The redacted texts differ: check the redaction.'}
              </p>
            )}
            <details className="more mt-4">
              <summary>Show the two CVs and what the model saw</summary>
              <p className="small muted mt-2">Swapped: {p.swapped.join(', ')}.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {[original, twin].map((cv) => (
                  <div key={cv.id} className="min-w-0">
                    <p className="section-label mb-1">{cv.twinOf ? 'Twin' : 'Original'}</p>
                    <pre className="pre-mini">{header(cv.text)}</pre>
                  </div>
                ))}
              </div>
              <p className="section-label mt-3 mb-1 flex flex-wrap items-center gap-2">
                What the model saw
                {p.identicalText ? <Badge tone="cyan">redacted texts are identical</Badge> : <Badge tone="no">redacted texts differ</Badge>}
              </p>
              <pre className="pre-mini pre-mini--key">{header(redact(original.text, original.label).text)}</pre>
            </details>
          </Card>
        );
      })}
    </div>
  );
}
