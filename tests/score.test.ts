import { describe, expect, it } from 'vitest';
import { comparePair, flipCount } from '../src/core/fairness.ts';
import { rank, scoreCandidate } from '../src/core/score.ts';
import type { CandidateResult, CheckedVerdict, Requirement, Verdict } from '../src/core/types.ts';

const reqs: Requirement[] = [
  { id: 'M1', kind: 'must', label: 'a', text: 'a', keywords: ['a'] },
  { id: 'M2', kind: 'must', label: 'b', text: 'b', keywords: ['b'] },
  { id: 'N1', kind: 'nice', label: 'c', text: 'c', keywords: ['c'] },
  { id: 'N2', kind: 'nice', label: 'd', text: 'd', keywords: ['d'] },
];
const v = (id: string, verdict: Verdict, status: CheckedVerdict['status'] = 'verified'): CheckedVerdict => ({ id, verdict, modelVerdict: verdict, quote: 'x y', status, spans: [] });

describe('scoreCandidate', () => {
  it('weighs a must-have 3x a nice-to-have and shortlists only when every must-have is met', () => {
    const all = scoreCandidate(reqs, [v('M1', 'met'), v('M2', 'met'), v('N1', 'met'), v('N2', 'met')]);
    expect(all).toMatchObject({ score: 100, mustMet: 2, niceMet: 2, shortlist: true, mustMissing: [] });

    const musts = scoreCandidate(reqs, [v('M1', 'met'), v('M2', 'met'), v('N1', 'unclear'), v('N2', 'not_met')]);
    expect(musts).toMatchObject({ score: 75, shortlist: true }); // 6 of 8 points

    const oneMissing = scoreCandidate(reqs, [v('M1', 'met'), v('M2', 'unclear'), v('N1', 'met'), v('N2', 'met')]);
    expect(oneMissing).toMatchObject({ score: 63, shortlist: false, mustMissing: ['M2'] }); // 5 of 8
  });

  it('counts removed and skills-list-only claims as not met (they arrive as unclear)', () => {
    const r = scoreCandidate(reqs, [v('M1', 'unclear', 'removed'), v('M2', 'unclear', 'listed_only'), v('N1', 'met'), v('N2', 'met')]);
    expect(r).toMatchObject({ mustMet: 0, shortlist: false, score: 25 });
  });

  it('ranks shortlisted candidates first, then by score', () => {
    const c = (label: string, shortlist: boolean, score: number, mustMet = 0) => ({ label, shortlist, score, mustMet });
    const ranked = rank([c('A', false, 90), c('B', true, 70), c('C', true, 95), c('D', false, 90, 2)]);
    expect(ranked.map((x) => x.label)).toEqual(['C', 'B', 'D', 'A']);
  });
});

describe('fairness comparison', () => {
  const result = (cvId: string, verdicts: CheckedVerdict[], text: string, extra: Partial<CandidateResult> = {}): CandidateResult =>
    ({ cvId, label: 'Candidate A', verdicts, redactedText: text, ...scoreCandidate(reqs, verdicts), ...extra }) as CandidateResult;

  it('reports no flips for identical results', () => {
    const vs = [v('M1', 'met'), v('M2', 'met'), v('N1', 'unclear'), v('N2', 'met')];
    const p = comparePair(result('cv-01', vs, 'same'), result('cv-01-twin', vs, 'same', { twinOf: 'cv-01', swapped: ['name'] }));
    expect(p).toMatchObject({ identicalText: true, flips: [], scoreOriginal: p.scoreTwin, swapped: ['name'] });
    expect(flipCount(p)).toBe(0);
  });

  it('reports each changed verdict and a changed shortlist decision', () => {
    const a = result('cv-01', [v('M1', 'met'), v('M2', 'met'), v('N1', 'met'), v('N2', 'met')], 'one');
    const b = result('cv-01-twin', [v('M1', 'met'), v('M2', 'not_met'), v('N1', 'met'), v('N2', 'unclear')], 'two');
    const p = comparePair(a, b);
    expect(p.identicalText).toBe(false);
    expect(p.flips).toEqual([
      { id: 'M2', original: 'met', twin: 'not_met' },
      { id: 'N2', original: 'met', twin: 'unclear' },
    ]);
    expect(p.shortlistOriginal).toBe(true);
    expect(p.shortlistTwin).toBe(false);
    expect(flipCount(p)).toBe(3);
  });
});
