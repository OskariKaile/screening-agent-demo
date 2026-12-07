// The fit note is written by a model that only sees the verified evidence, never the CV. Then
// plain code checks the note too:
//   1. every id the model lists in claims_met must be verified as met;
//   2. a sentence that names a requirement which is NOT verified as met must say so
//      (contain a gap word like "no", "not", "unclear", "missing"); otherwise it is removed.
// If nothing is left, code writes the note from the verified verdicts instead.

import type { CheckedVerdict, NoteResult, Requirement, ScoreResult } from './types.ts';

const GAP = /\b(?:no|not|none|never|lacks?|lacking|missing|unclear|unverified|unconfirmed|without|limited|below|gaps?|only|basic|beginner|check|confirm|verify|shows? no)\b|n['’]t\b/i;

export const splitSentences = (text: string) =>
  text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[\p{Lu}"'(\d])/u).filter(Boolean);

// Words too general to say which requirement a sentence is about. A model once gave "Python" and
// "Data quality testing" the keyword "data", so "cloud data warehouse" counted as a claim about both.
const GENERIC = new Set(['data', 'experience', 'experienced', 'years', 'year', 'strong', 'skills', 'skill', 'work', 'working', 'building', 'build', 'hands-on', 'professional', 'level', 'tools', 'tool', 'knowledge', 'good', 'solid', 'team', 'processing']);

/**
 * Keywords that point to one requirement: generic words are dropped, and a word shared by two
 * requirements stays only with the one that has it in its own name ("dbt" stays with "dbt", not
 * with "Data quality testing").
 */
export function distinctiveKeywords(requirements: Requirement[]): Map<string, string[]> {
  const norm = (k: string) => k.toLowerCase().trim();
  const count = new Map<string, number>();
  for (const r of requirements) for (const k of new Set(r.keywords.map(norm))) count.set(k, (count.get(k) ?? 0) + 1);
  const inLabel = (r: Requirement, k: string) => mentions(r.label, r, [k]);
  return new Map(
    requirements.map((r) => [r.id, [...new Set(r.keywords.map(norm))].filter((k) => k && !GENERIC.has(k) && (count.get(k) === 1 || inLabel(r, k)))]),
  );
}

export function mentions(sentence: string, req: Requirement, keywords: string[] = req.keywords): boolean {
  const s = sentence.toLowerCase();
  return keywords.some((k) => {
    const kw = k.toLowerCase().trim();
    if (!kw) return false;
    if (kw.includes(' ')) return s.includes(kw);
    // a word, or the start of one ("financ" matches "finance"), but not inside another word
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}`, 'u').test(s);
  });
}

export function checkNote(
  answer: { note: string; claims_met: string[] },
  requirements: Requirement[],
  verdicts: CheckedVerdict[],
  score: ScoreResult,
): NoteResult {
  const verifiedMet = new Set(verdicts.filter((v) => v.verdict === 'met' && v.status === 'verified').map((v) => v.id));
  const claimsRejected = [...new Set(answer.claims_met)].filter((id) => !verifiedMet.has(id));
  const unverified = requirements.filter((r) => !verifiedMet.has(r.id));

  const keywords = distinctiveKeywords(requirements);
  const removed: NoteResult['removed'] = [];
  const kept = splitSentences(answer.note).filter((sentence) => {
    for (const req of unverified) {
      const listedAsMet = claimsRejected.includes(req.id);
      if (mentions(sentence, req, keywords.get(req.id)) && (listedAsMet || !GAP.test(sentence))) {
        removed.push({ sentence, reason: `says "${req.label}" is met, but the evidence check did not verify it` });
        return false;
      }
    }
    return true;
  });

  if (!kept.length) return { text: fallbackNote(requirements, verdicts, score), source: 'fallback', removed, claimsRejected };
  // a removed first sentence can leave the next one starting with "However," or "Also,"
  if (removed.length) kept[0] = kept[0].replace(/^(?:however|but|also|additionally|still|yet|and),?\s+(\p{L})/iu, (_, c: string) => c.toUpperCase());
  return { text: kept.join(' '), source: removed.length ? 'edited' : 'model', removed, claimsRejected };
}

/** The note code writes when the model's note fails the check (or the model fails). */
export function fallbackNote(requirements: Requirement[], verdicts: CheckedVerdict[], score: ScoreResult): string {
  const met = (r: Requirement) => verdicts.find((v) => v.id === r.id)?.verdict === 'met';
  const labels = (rs: Requirement[]) => rs.map((r) => r.label).join(', ');
  const musts = requirements.filter((r) => r.kind === 'must');
  const nices = requirements.filter((r) => r.kind === 'nice' && met(r));
  const missing = musts.filter((r) => !met(r));
  const parts = [`Meets ${score.mustMet} of ${score.mustTotal} must-haves${score.mustMet ? ` (${labels(musts.filter(met))})` : ''}.`];
  parts.push(missing.length ? `Not met or not shown in the CV: ${labels(missing)}.` : 'Every must-have is backed by a quote from the CV.');
  if (nices.length) parts.push(`Nice-to-haves with evidence: ${labels(nices)}.`);
  return parts.join(' ');
}
