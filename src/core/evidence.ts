// The evidence check: plain code, no model. Every claim the model makes about a CV comes with a
// quote, and the quote has to really be in the (redacted) CV text the model was given.
//
// Matching is forgiving about formatting only: case, runs of whitespace and line breaks,
// typographic quotes and dashes, and markdown marks (* _ ` # >). Words have to match exactly.
// A claim whose quote is not found is dropped and counted, and the requirement becomes
// "unclear (no evidence)". A "met" claim whose quote sits only in a skills list is lowered to
// unclear: listing a tool is not evidence of having used it.

import type { CheckedVerdict, RawVerdict, Requirement } from './types.ts';

const CHAR_MAP: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '′': "'", '`': '',
  '“': '"', '”': '"', '„': '"', '″': '"',
  '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '−': '-',
  '…': '...', ' ': ' ', '*': '', '_': '', '#': '', '>': '',
};

/**
 * Lowercase, unify quotes and dashes, drop markdown marks, collapse whitespace.
 * `map[i]` is the index in the original text of normalised character i, so a match can be
 * turned back into a highlight in the text the recruiter sees.
 */
export function normalizeWithMap(text: string): { norm: string; map: number[] } {
  let norm = '';
  const map: number[] = [];
  let lastWasSpace = true; // also trims leading whitespace
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    let out = ch in CHAR_MAP ? CHAR_MAP[ch] : ch.normalize('NFKC').toLowerCase();
    if (/\s/.test(out)) out = ' ';
    for (const c of out) {
      if (c === ' ') {
        if (lastWasSpace) continue;
        lastWasSpace = true;
      } else lastWasSpace = false;
      norm += c;
      map.push(i);
    }
  }
  if (norm.endsWith(' ')) {
    norm = norm.slice(0, -1);
    map.pop();
  }
  return { norm, map };
}

export const normalize = (text: string) => normalizeWithMap(text).norm;

/** Models like to wrap quotes in quote marks, start with a bullet or end with a full stop. */
function tidyFragment(s: string): string {
  return s.replace(/^[\s"'.,;:!?\-–]+/, '').replace(/[\s"'.,;:!?\-–]+$/, '');
}

export type QuoteCheck =
  | { found: true; spans: [number, number][] }
  | { found: false; reason: 'empty' | 'too_short' | 'not_found' };

/** Minimum size of a quote that counts as evidence: a single word like "SQL" proves nothing. */
const MIN_WORDS = 2;
const MIN_CHARS = 8;
/** Fragments joined with "..." must sit close together, in order. */
const MAX_GAP = 300;

/**
 * Is `quote` in `text`? Returns the character spans in the original text.
 * A quote may skip words with "..." if every piece is in the text, in order, close together.
 */
export function findQuote(text: string, quote: string): QuoteCheck {
  const q = normalize(quote);
  if (!tidyFragment(q)) return { found: false, reason: 'empty' };
  const fragments = q.split(/\s*(?:\[\.\.\.\]|\.\.\.)\s*/).map(tidyFragment).filter(Boolean);
  const words = fragments.join(' ').split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (words.length < MIN_WORDS || fragments.join(' ').length < MIN_CHARS) return { found: false, reason: 'too_short' };

  const { norm, map } = normalizeWithMap(text);
  const spans: [number, number][] = [];
  let from = 0;
  for (const [i, frag] of fragments.entries()) {
    const at = norm.indexOf(frag, from);
    if (at < 0 || (i > 0 && at - from > MAX_GAP)) return { found: false, reason: 'not_found' };
    const end = at + frag.length;
    spans.push([map[at], map[end - 1] + 1]);
    from = end;
  }
  return { found: true, spans };
}

/** Character ranges of the text that are a skills / keywords / tools list. */
export function skillsRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const heading = /^#{1,6}\s*(?:technical\s+|key\s+|core\s+)?(?:skills|keywords|tools|technologies|tech stack|competencies|kenntnisse)\b.*$/gim;
  for (const m of text.matchAll(heading)) {
    const start = m.index!;
    const next = text.slice(start + m[0].length).search(/^#{1,6}\s/m);
    ranges.push([start, next < 0 ? text.length : start + m[0].length + next]);
  }
  const line = /^\s*(?:skills|keywords|tools|tech stack|technologies)\s*:.*$/gim;
  for (const m of text.matchAll(line)) ranges.push([m.index!, m.index! + m[0].length]);
  return ranges;
}

const inside = (span: [number, number], ranges: [number, number][]) =>
  ranges.some(([a, b]) => span[0] >= a && span[1] <= b);

const REASONS = {
  empty: 'no quote given for this claim',
  too_short: 'quote too short to count as evidence',
  not_found: 'quote not found in the CV',
} as const;

export interface EvidenceResult {
  verdicts: CheckedVerdict[];
  /** answers that carried a quote or a met / not met verdict */
  claims: number;
  /** claims dropped because the quote is not in the CV */
  removed: number;
  /** met claims lowered to unclear because the quote is only in a skills list */
  downgraded: number;
}

/** Check the model's answers for one CV. Returns one checked verdict per requirement, in order. */
export function checkEvidence(raw: RawVerdict[], requirements: Requirement[], cvText: string): EvidenceResult {
  const skills = skillsRanges(cvText);
  let claims = 0;
  let removed = 0;
  let downgraded = 0;
  const verdicts = requirements.map((req): CheckedVerdict => {
    const answer = raw.find((r) => r.id === req.id);
    if (!answer) {
      return { id: req.id, verdict: 'unclear', modelVerdict: 'unclear', quote: '', status: 'no_evidence', reason: 'the model gave no answer for this requirement', spans: [] };
    }
    const base = { id: req.id, modelVerdict: answer.verdict, quote: answer.quote ?? '' };
    const isClaim = answer.verdict !== 'unclear' || base.quote.trim() !== '';
    if (!isClaim) return { ...base, verdict: 'unclear', status: 'no_evidence', spans: [] };
    claims++;

    const check = findQuote(cvText, base.quote);
    if (!check.found) {
      removed++;
      return { ...base, verdict: 'unclear', status: 'removed', reason: REASONS[check.reason], spans: [] };
    }
    if (answer.verdict === 'met' && check.spans.every((s) => inside(s, skills))) {
      downgraded++;
      return { ...base, verdict: 'unclear', status: 'listed_only', reason: 'only listed in the skills section, no evidence of use', spans: check.spans };
    }
    return { ...base, verdict: answer.verdict, status: 'verified', spans: check.spans };
  });
  return { verdicts, claims, removed, downgraded };
}
