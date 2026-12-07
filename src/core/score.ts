// Score and ranking: plain code over the CHECKED verdicts only. The model never scores anyone.
//
//   score     = points / max points * 100, where a verified "met" must-have is worth 3 points and
//               a verified "met" nice-to-have 1 point. Not met and unclear are worth 0.
//   shortlist = every must-have verified as met. "Unclear" is not "met": a must-have without
//               evidence keeps a candidate off the shortlist, and the recruiter sees which one.
//   ranking   = shortlisted first, then score, then more must-haves met.

import type { CandidateResult, CheckedVerdict, Requirement, ScoreResult } from './types.ts';

export const WEIGHTS = { must: 3, nice: 1 } as const;

export function scoreCandidate(requirements: Requirement[], verdicts: CheckedVerdict[]): ScoreResult {
  const met = (r: Requirement) => verdicts.find((v) => v.id === r.id)?.verdict === 'met';
  const musts = requirements.filter((r) => r.kind === 'must');
  const nices = requirements.filter((r) => r.kind === 'nice');
  const mustMet = musts.filter(met).length;
  const niceMet = nices.filter(met).length;
  const max = WEIGHTS.must * musts.length + WEIGHTS.nice * nices.length;
  const points = WEIGHTS.must * mustMet + WEIGHTS.nice * niceMet;
  return {
    score: max ? Math.round((100 * points) / max) : 0,
    mustMet,
    mustTotal: musts.length,
    niceMet,
    niceTotal: nices.length,
    shortlist: musts.length > 0 && mustMet === musts.length,
    mustMissing: musts.filter((r) => !met(r)).map((r) => r.id),
  };
}

export function rank<T extends Pick<CandidateResult, 'shortlist' | 'score' | 'mustMet' | 'label'>>(results: T[]): T[] {
  return [...results].sort(
    (a, b) =>
      Number(b.shortlist) - Number(a.shortlist) || b.score - a.score || b.mustMet - a.mustMet || a.label.localeCompare(b.label),
  );
}
