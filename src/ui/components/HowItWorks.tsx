import { WEIGHTS } from '../../core/score.ts';
import type { ApiStatus } from '../api.ts';
import { Card, CardHeader } from './ui.tsx';

/** [who does it, step, one line] */
const STEPS: [string, string, string][] = [
  ['LLM', 'Requirements', 'reads the must-haves and nice-to-haves from the ad.'],
  ['Code', 'Redaction', 'removes name, contact details, age, nationality, gender and photo from each CV.'],
  ['LLM', 'Verdicts', 'met, not met or unclear for each requirement, with a quote from the CV.'],
  ['Code', 'Quote check', 'drops any claim whose quote is not in the CV.'],
  ['Code', 'Score', `must-have ${WEIGHTS.must} points, nice-to-have ${WEIGHTS.nice}. Shortlist = proof for every must-have.`],
  ['LLM', 'Fit note', 'written from the checked quotes only; code checks the note too.'],
  ['Code', 'Fairness', 'twin CVs must get the same result.'],
];

export function HowItWorks({ status }: { status?: ApiStatus | null }) {
  return (
    <div className="space-y-4">
      <p className="intro">
        The model reads and writes. <em style={{ color: 'var(--cyan)', fontStyle: 'normal' }}>Plain code</em> checks and decides, so a made-up claim
        cannot change the ranking.
      </p>
      <Card label="Steps">
        <CardHeader title="Steps" />
        <ol className="steps">
          {STEPS.map(([who, title, text]) => (
            <li key={title}>
              <span>
                <b>{title}</b> <span className={who === 'Code' ? 'who who--code' : 'who'}>{who === 'Code' ? 'code' : 'LLM'}</span> {text}
              </span>
            </li>
          ))}
        </ol>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card label="Model">
          <CardHeader title="Model" />
          <dl className="hud__list">
            <div>
              <dt>Main</dt>
              <dd>{status?.live ? status.model : status?.reachable ? 'no key set (mock only)' : 'local API offline (mock only)'}</dd>
            </div>
            <div>
              <dt>Backup</dt>
              <dd>{status?.fallback ?? '–'}</dd>
            </div>
            <div>
              <dt>Tracing</dt>
              <dd>{status?.langfuse ? 'Langfuse' : 'off'}</dd>
            </div>
          </dl>
        </Card>
        <Card label="Why">
          <CardHeader title="Why" />
          <p className="muted">AI that screens job applicants is high-risk under the EU AI Act. So every verdict carries its proof, and every run is fairness-tested.</p>
          <details className="more mt-3">
            <summary>More</summary>
            <p className="small muted mt-2">
              Scores never go down for being "overqualified", which is often a stand-in for age. The recruiter sees "Candidate A, B…", not names.
              All companies, people and CVs here are fictional.
            </p>
          </details>
        </Card>
      </div>
    </div>
  );
}
