// The ranked candidate list and the detail view (fit note, requirement chips, evidence, CV).

import type { CandidateResult, CheckedVerdict, Requirement } from '../../core/types.ts';
import { testProfile } from '../../data/dataset.ts';
import { CvText } from './CvText.tsx';
import { Badge, Card, VERDICT_STYLE, cn, verdictText } from './ui.tsx';

const money = (x: number) => (x === 0 ? '$0' : x < 0.01 ? `$${x.toFixed(5)}` : `$${x.toFixed(3)}`);
const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

/** One row of the ranking: rank, name, shortlist badge, score, and one line of the fit note. */
export function CandidateCard({ c, rank, selected, onSelect }: { c: CandidateResult; rank: number; requirements?: Requirement[]; selected: boolean; onSelect: () => void }) {
  return (
    <button onClick={onSelect} aria-pressed={selected} className="row">
      <span className="row__n">{String(rank).padStart(2, '0')}</span>
      <span className="row__main">
        <span className="row__top">
          <span className="row__name">{c.label}</span>
          {c.shortlist && <Badge tone="cyan">Shortlist</Badge>}
        </span>
        <span className="row__note">{c.note.text}</span>
      </span>
      <span className={cn('row__score', !c.shortlist && 'dim')}>{c.score}</span>
    </button>
  );
}

function Chip({ r, v, active, onClick }: { r: Requirement; v: CheckedVerdict; active: boolean; onClick: () => void }) {
  const s = VERDICT_STYLE[v.verdict];
  return (
    <button onClick={onClick} aria-pressed={active} title={`${r.text}: ${verdictText(v)}`} className={cn('vchip', s.cls)}>
      <i aria-hidden>{s.icon}</i>
      <span>{r.label}</span>
      {v.status === 'removed' && <small>removed</small>}
      {v.status === 'listed_only' && <small>list only</small>}
    </button>
  );
}

const WHY: Record<CheckedVerdict['status'], (v: CheckedVerdict) => string> = {
  verified: () => 'Quote found in the CV (lit up below).',
  removed: (v) => `${v.reason ? v.reason[0].toUpperCase() + v.reason.slice(1) : 'Quote not found'}, so the claim was dropped.`,
  listed_only: () => 'Only in the skills list, which is not proof of use, so it counts as unclear.',
  no_evidence: () => 'The CV says nothing about this.',
};

function Evidence({ r, v }: { r: Requirement; v: CheckedVerdict }) {
  const s = VERDICT_STYLE[v.verdict];
  return (
    <div className="box">
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={s.tone}>{s.text}</Badge>
        <span className="bright">{r.text}</span>
      </p>
      {v.quote ? <blockquote className={cn('quote', v.status === 'removed' && 'removed')}>“{v.quote.replace(/\*\*/g, '').trim()}”</blockquote> : null}
      <p className="small muted mt-2">
        {WHY[v.status](v)}
        {v.modelVerdict !== v.verdict && ` The model said ${VERDICT_STYLE[v.modelVerdict].text}.`}
      </p>
    </div>
  );
}

export function CandidateDetail({ c, jobId, requirements, selectedReq, onSelectReq }: { c: CandidateResult; jobId: string; requirements: Requirement[]; selectedReq: string | null; onSelectReq: (id: string | null) => void }) {
  const active = requirements.find((r) => r.id === selectedReq);
  const activeVerdict = c.verdicts.find((v) => v.id === selectedReq);
  const missing = requirements.filter((r) => c.mustMissing.includes(r.id)).map((r) => r.label);
  const redactions = Object.entries(c.redactions);
  return (
    <Card accent="key" label={`${c.label} in detail`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="detail__name">{c.label}</h2>
        <span className="detail__score">
          {c.score}
          <small>/100</small>
        </span>
      </div>
      <p className="mt-1 small">
        {c.shortlist ? <span style={{ color: 'var(--cyan)' }}>Shortlisted: every must-have has proof.</span> : <span className="muted">Not shortlisted: missing {missing.join(', ')}.</span>}
      </p>

      {c.error && <p className="box mt-3" style={{ color: 'var(--no)' }}>{c.error}</p>}

      <p className="note mt-4">{c.note.text}</p>
      {c.note.source !== 'model' && (
        <p className="mt-2">
          <Badge tone="amber" dashed>{c.note.source === 'edited' ? 'note edited by the check' : 'note written by code'}</Badge>
        </p>
      )}

      <div className="section-label mt-6">Requirements · click one for the proof</div>
      {(['must', 'nice'] as const).map((kind) => (
        <div key={kind} className="chip-row">
          <span className="lbl">{kind === 'must' ? 'Must-have' : 'Nice to have'}</span>
          {requirements
            .filter((r) => r.kind === kind)
            .map((r) => {
              const v = c.verdicts.find((x) => x.id === r.id);
              return v ? <Chip key={r.id} r={r} v={v} active={selectedReq === r.id} onClick={() => onSelectReq(selectedReq === r.id ? null : r.id)} /> : null;
            })}
        </div>
      ))}
      {active && activeVerdict && (
        <div className="mt-3">
          <Evidence r={active} v={activeVerdict} />
        </div>
      )}

      <div className="section-label mt-6">CV, as the model saw it</div>
      <CvText text={c.redactedText} verdicts={c.verdicts} selected={selectedReq} onSelect={onSelectReq} />

      <details className="more mt-4">
        <summary>Details</summary>
        <dl className="hud__list hud__list--left mt-2">
          <div>
            <dt>Test CV</dt>
            <dd>{testProfile(jobId, c.cvId, c.profile)}</dd>
          </div>
          <div>
            <dt>Redacted</dt>
            <dd>{redactions.map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(', ') || 'nothing'}</dd>
          </div>
          <div>
            <dt>Quote check</dt>
            <dd>
              {c.removed} of {c.claims} claim{c.claims === 1 ? '' : 's'} removed
              {c.downgraded ? `, ${c.downgraded} lowered (skills list only)` : ''}
            </dd>
          </div>
          {c.note.removed.map((r) => (
            <div key={r.sentence}>
              <dt>Note check</dt>
              <dd>
                <span className="struck">{r.sentence}</span> Removed: {r.reason}.
              </dd>
            </div>
          ))}
          <div>
            <dt>Model calls</dt>
            <dd>
              {c.calls.length} ({c.calls.map((x) => x.step + (x.attempt > 1 ? ' retry' : '')).join(', ')}) · {secs(c.ms)} · {money(c.cost)}
            </dd>
          </div>
        </dl>
      </details>
    </Card>
  );
}
