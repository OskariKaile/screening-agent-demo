// The job ad and the requirements the model extracted from it, in one section that is closed
// by default (the ranking is the main thing on the page).

import type { CallLog, Job, Requirement } from '../../core/types.ts';
import { Badge } from './ui.tsx';

function AdText({ text }: { text: string }) {
  return (
    <div className="space-y-1">
      {text.split('\n').map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />;
        if (line.startsWith('# ')) return <p key={i} className="posting__title">{line.slice(2)}</p>;
        if (line.startsWith('## ')) return <p key={i} className="section-label pt-2">{line.slice(3)}</p>;
        if (line.startsWith('- ')) return <p key={i} className="muted posting__item"><span style={{ color: 'var(--amber)' }}>›</span> {line.slice(2)}</p>;
        return <p key={i} className="muted">{line.replace(/\*\*/g, '')}</p>;
      })}
    </div>
  );
}

export function JobDetails({ job, requirements, calls, dropped }: { job: Job; requirements: Requirement[]; calls: CallLog[]; dropped: string[] }) {
  const retried = calls.filter((c) => !c.ok);
  const musts = requirements.filter((r) => r.kind === 'must').length;
  return (
    <details className="hud drawer">
      <summary>
        <span className="drawer__label">Job ad and requirements</span>
        <span className="drawer__meta">
          {requirements.length ? `${musts} must-haves · ${requirements.length - musts} nice to have` : 'reading the ad…'}
        </span>
        {retried.length > 0 && <Badge tone="amber">retried once</Badge>}
      </summary>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="min-w-0">
          <p className="small faint mb-2">{job.company}</p>
          <AdText text={job.text} />
        </div>
        <div className="min-w-0">
          <p className="small muted mb-2">The model read these from the ad. Code checked the format and numbered them.</p>
          <dl className="hud__list hud__list--left">
            {requirements.map((r) => (
              <div key={r.id}>
                <dt>
                  {r.id} · <span style={{ color: r.kind === 'must' ? 'var(--amber)' : 'var(--ink-dim)' }}>{r.kind === 'must' ? 'must' : 'nice'}</span>
                </dt>
                <dd>{r.text}</dd>
              </div>
            ))}
          </dl>
          {retried.map((c) => (
            <p key={c.attempt} className="small muted mt-3">
              <span style={{ color: 'var(--amber)' }}>Retried once:</span> the first answer failed the format check ({c.error?.split(';')[0]}). The model was
              asked again and the second answer passed.
            </p>
          ))}
          {dropped.length > 0 && <p className="small muted mt-3">Dropped because they name a protected trait: {dropped.join('; ')}</p>}
        </div>
      </div>
    </details>
  );
}
