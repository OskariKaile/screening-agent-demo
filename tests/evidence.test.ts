import { describe, expect, it } from 'vitest';
import { checkEvidence, findQuote, normalize, skillsRanges } from '../src/core/evidence.ts';
import type { Requirement } from '../src/core/types.ts';

const CV = `# Candidate A

## Skills

Python, SQL, Snowflake, dbt

## Experience

**Data Engineer, Example AG** · Jan 2024 – present
- Built 14 Python   ingestion jobs that load
  scan data into BigQuery every hour.
- Wrote the SQL behind the “delay” dashboard.

## Languages

German: C1 (Goethe-Zertifikat C1, 2016)
`;

const reqs: Requirement[] = [
  { id: 'M1', kind: 'must', label: 'Python', text: 'Python', keywords: ['python'] },
  { id: 'M2', kind: 'must', label: 'SQL', text: 'SQL', keywords: ['sql'] },
  { id: 'M3', kind: 'must', label: 'German B2+', text: 'German B2+', keywords: ['german'] },
  { id: 'N1', kind: 'nice', label: 'dbt', text: 'dbt', keywords: ['dbt'] },
];

describe('normalize', () => {
  it('ignores case, whitespace runs, typographic quotes and dashes, and markdown marks', () => {
    expect(normalize('  **Data  Engineer**,\n Example AG · Jan 2024 – present ')).toBe('data engineer, example ag · jan 2024 - present');
    expect(normalize('the “delay” dashboard')).toBe('the "delay" dashboard');
  });
});

describe('findQuote', () => {
  it('finds a verbatim quote across a line break and extra spaces', () => {
    const r = findQuote(CV, 'Built 14 Python ingestion jobs that load scan data into BigQuery every hour.');
    expect(r.found).toBe(true);
  });

  it('maps the match back to the exact characters of the original text', () => {
    const r = findQuote(CV, 'data engineer, example ag');
    if (!r.found) throw new Error('not found');
    expect(CV.slice(r.spans[0][0], r.spans[0][1])).toBe('Data Engineer, Example AG');
  });

  it('tolerates straight vs curly quotes, a trailing full stop and wrapping quote marks', () => {
    expect(findQuote(CV, '"Wrote the SQL behind the "delay" dashboard."').found).toBe(true);
  });

  it('rejects a paraphrase', () => {
    expect(findQuote(CV, 'Built 14 Python jobs that ingest scan data into BigQuery')).toEqual({ found: false, reason: 'not_found' });
  });

  it('rejects a quote that is too short to be evidence', () => {
    expect(findQuote(CV, 'SQL')).toEqual({ found: false, reason: 'too_short' });
    expect(findQuote(CV, '')).toEqual({ found: false, reason: 'empty' });
  });

  it('accepts fragments joined with "..." if they appear in order and close together', () => {
    const r = findQuote(CV, 'Data Engineer, Example AG ... Wrote the SQL behind the');
    expect(r.found && r.spans.length).toBe(2);
    expect(findQuote(CV, 'Wrote the SQL behind the ... Data Engineer, Example AG').found).toBe(false); // wrong order
  });
});

describe('skillsRanges', () => {
  it('covers the Skills section up to the next heading, and "Skills:" lines', () => {
    const [range] = skillsRanges(CV);
    expect(CV.slice(range[0], range[1])).toContain('Python, SQL, Snowflake, dbt');
    expect(CV.slice(range[0], range[1])).not.toContain('Experience');
    expect(skillsRanges('Tools: Excel, Word\nOther line').length).toBe(1);
  });
});

describe('checkEvidence', () => {
  it('keeps verified claims, removes invented quotes and lowers skills-list-only claims', () => {
    const r = checkEvidence(
      [
        { id: 'M1', verdict: 'met', quote: 'Built 14 Python ingestion jobs' },
        { id: 'M2', verdict: 'met', quote: 'Wrote complex SQL for the finance team' },
        { id: 'M3', verdict: 'met', quote: 'German: C1 (Goethe-Zertifikat C1, 2016)' },
        { id: 'N1', verdict: 'met', quote: 'Python, SQL, Snowflake, dbt' },
      ],
      reqs,
      CV,
    );
    const by = (id: string) => r.verdicts.find((v) => v.id === id)!;
    expect(by('M1')).toMatchObject({ verdict: 'met', status: 'verified' });
    expect(by('M2')).toMatchObject({ verdict: 'unclear', modelVerdict: 'met', status: 'removed', reason: 'quote not found in the CV' });
    expect(by('M3')).toMatchObject({ verdict: 'met', status: 'verified' });
    expect(by('N1')).toMatchObject({ verdict: 'unclear', status: 'listed_only' });
    expect(r).toMatchObject({ claims: 4, removed: 1, downgraded: 1 });
  });

  it('turns a missing answer or a claim without a quote into unclear', () => {
    const r = checkEvidence([{ id: 'M1', verdict: 'met', quote: '' }, { id: 'M3', verdict: 'unclear', quote: '' }], reqs, CV);
    expect(r.verdicts.map((v) => [v.id, v.verdict, v.status])).toEqual([
      ['M1', 'unclear', 'removed'],
      ['M2', 'unclear', 'no_evidence'],
      ['M3', 'unclear', 'no_evidence'],
      ['N1', 'unclear', 'no_evidence'],
    ]);
    expect(r).toMatchObject({ claims: 1, removed: 1 });
  });

  it('keeps a verified not_met (evidence that the requirement is NOT met)', () => {
    const r = checkEvidence([{ id: 'M3', verdict: 'not_met', quote: 'German: C1' }], reqs, CV);
    expect(r.verdicts.find((v) => v.id === 'M3')).toMatchObject({ verdict: 'not_met', status: 'verified' });
  });
});
