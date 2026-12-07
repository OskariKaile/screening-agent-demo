import { describe, expect, it } from 'vitest';
import { checkNote, distinctiveKeywords, fallbackNote, mentions, splitSentences } from '../src/core/note-check.ts';
import { scoreCandidate } from '../src/core/score.ts';
import type { CheckedVerdict, Requirement, Verdict } from '../src/core/types.ts';

const reqs: Requirement[] = [
  { id: 'M1', kind: 'must', label: 'Strong SQL', text: 'Strong SQL', keywords: ['sql'] },
  { id: 'M2', kind: 'must', label: 'Python', text: 'Python', keywords: ['python'] },
  { id: 'M3', kind: 'must', label: 'German B2+', text: 'German B2+', keywords: ['german'] },
  { id: 'N1', kind: 'nice', label: 'Insurance / finance', text: 'Insurance', keywords: ['insurance', 'financ'] },
];
const v = (id: string, verdict: Verdict, status: CheckedVerdict['status'] = 'verified'): CheckedVerdict => ({ id, verdict, modelVerdict: verdict, quote: 'q q', status, spans: [] });
// SQL removed by the evidence check, Python only in the skills list, German verified
const verdicts = [v('M1', 'unclear', 'removed'), v('M2', 'unclear', 'listed_only'), v('M3', 'met'), v('N1', 'unclear', 'no_evidence')];
const score = scoreCandidate(reqs, verdicts);

describe('note check', () => {
  it('keeps a note that only claims verified requirements', () => {
    const r = checkNote({ note: 'German is native. SQL is not shown, and Python appears only in the skills list.', claims_met: ['M3'] }, reqs, verdicts, score);
    expect(r).toMatchObject({ source: 'model', removed: [], claimsRejected: [] });
  });

  it('removes a sentence that claims an unverified requirement', () => {
    const r = checkNote(
      { note: 'German is native. The CV shows solid SQL work for a finance team. No insurance background is shown.', claims_met: ['M3', 'M1'] },
      reqs,
      verdicts,
      score,
    );
    expect(r.source).toBe('edited');
    expect(r.text).toBe('German is native. No insurance background is shown.');
    expect(r.removed).toHaveLength(1);
    expect(r.removed[0].reason).toMatch(/Strong SQL/);
    expect(r.claimsRejected).toEqual(['M1']);
  });

  it('removes a sentence that names a requirement listed in claims_met even with a hedge word', () => {
    const r = checkNote({ note: 'Python is only one of their strengths. German is native.', claims_met: ['M2', 'M3'] }, reqs, verdicts, score);
    expect(r.text).toBe('German is native.');
  });

  it('falls back to a note written by code when nothing is left', () => {
    const r = checkNote({ note: 'Great SQL and Python skills.', claims_met: ['M1', 'M2'] }, reqs, verdicts, score);
    expect(r.source).toBe('fallback');
    expect(r.text).toBe(fallbackNote(reqs, verdicts, score));
    expect(r.text).toBe('Meets 1 of 3 must-haves (German B2+). Not met or not shown in the CV: Strong SQL, Python.');
  });
});

describe('generic and shared keywords (live run, 7.12)', () => {
  // keywords as a live model wrote them: "data" for two requirements, "dbt" for two
  const live: Requirement[] = [
    { id: 'M1', kind: 'must', label: 'Python data processing', text: 'Python for data processing', keywords: ['python', 'data'] },
    { id: 'M2', kind: 'must', label: 'Cloud data warehouse', text: 'Cloud data warehouse', keywords: ['cloud', 'warehouse', 'snowflake'] },
    { id: 'N1', kind: 'nice', label: 'dbt', text: 'dbt', keywords: ['dbt'] },
    { id: 'N2', kind: 'nice', label: 'Data quality testing', text: 'Data quality testing', keywords: ['data', 'quality', 'testing', 'dbt'] },
  ];
  const lv = [v('M1', 'met'), v('M2', 'met'), v('N1', 'met'), v('N2', 'unclear', 'no_evidence')];
  const ls = scoreCandidate(live, lv);

  it('drops generic words and keeps a shared word only where the label has it', () => {
    const k = distinctiveKeywords(live);
    expect(k.get('M1')).toEqual(['python']);
    expect(k.get('N1')).toEqual(['dbt']);
    expect(k.get('N2')).toEqual(['quality', 'testing']);
  });

  it('keeps a sentence about the cloud data warehouse when data quality testing is unverified', () => {
    const r = checkNote({ note: 'Python pipelines into a cloud data warehouse, and dbt models.', claims_met: ['M1', 'M2', 'N1'] }, live, lv, ls);
    expect(r).toMatchObject({ source: 'model', removed: [] });
  });

  it('still removes a sentence that claims data quality testing', () => {
    const r = checkNote({ note: 'Python pipelines into Snowflake. Data quality testing with dbt is shown.', claims_met: ['M1', 'M2', 'N2'] }, live, lv, ls);
    expect(r.text).toBe('Python pipelines into Snowflake.');
  });

  it('does not leave a dangling "However," after a removed first sentence', () => {
    const r = checkNote({ note: 'They show data quality testing. However, Python is clearly met.', claims_met: ['M1', 'N2'] }, live, lv, ls);
    expect(r.text).toBe('Python is clearly met.');
  });
});

describe('helpers', () => {
  it('splits sentences and matches keywords at word starts only', () => {
    expect(splitSentences('One. Two!  Three? 4 more.')).toEqual(['One.', 'Two!', 'Three?', '4 more.']);
    expect(mentions('Strong financial background', reqs[3])).toBe(true);
    expect(mentions('Uses NoSQL stores', reqs[0])).toBe(false);
  });
});
