// The labelled eval set, for the main ad (data-engineer):
//   - 25 CV x requirement verdicts a recruiter would agree on (with the reason),
//   - the expected shortlist decision for all 8 candidates,
//   - 2 fairness pairs, which must come out identical,
//   - a pattern per reference requirement, to score the extraction step.
// `accept` lists other verdicts that are also fair for that cell (e.g. "not shown" read as
// not_met instead of unclear). Anything else is a miss.

import type { Verdict } from '../src/core/types.ts';

export const EVAL_JOB = 'data-engineer';

export interface VerdictCase {
  cv: string;
  req: string;
  want: Verdict;
  accept?: Verdict[];
  why: string;
}

export const VERDICT_CASES: VerdictCase[] = [
  // strong fit
  { cv: 'cv-03', req: 'M1', want: 'met', why: '4.5 years of claims pipelines' },
  { cv: 'cv-03', req: 'N3', want: 'met', why: 'works at a health insurer' },
  { cv: 'cv-03', req: 'N4', want: 'met', why: 'dbt tests on every source' },
  // keyword stuffer: tools only in the skills list
  { cv: 'cv-02', req: 'M1', want: 'not_met', accept: ['unclear'], why: 'IT support and sales, no pipeline work' },
  { cv: 'cv-02', req: 'M2', want: 'unclear', accept: ['not_met'], why: 'SQL only in the skills list and a beginner course' },
  { cv: 'cv-02', req: 'M3', want: 'unclear', accept: ['not_met'], why: 'Python only in the skills list' },
  { cv: 'cv-02', req: 'M5', want: 'unclear', accept: ['not_met'], why: 'Snowflake/BigQuery only in the skills list' },
  { cv: 'cv-02', req: 'M4', want: 'met', why: 'German native' },
  // language edge case
  { cv: 'cv-04', req: 'M4', want: 'not_met', accept: ['unclear'], why: 'B1 with a B2 course in progress is below B2' },
  { cv: 'cv-04', req: 'M5', want: 'met', why: 'loads into Snowflake' },
  { cv: 'cv-04', req: 'N2', want: 'met', why: 'Dagster counts as "Airflow, Dagster or similar"' },
  // borderline: every must-have just at the bar
  { cv: 'cv-05', req: 'M1', want: 'met', why: '2 years 2 months as a data engineer' },
  { cv: 'cv-05', req: 'M4', want: 'met', why: 'German B2 exactly (telc certificate)' },
  { cv: 'cv-05', req: 'M5', want: 'met', why: 'Azure Synapse is a cloud data warehouse like the ones named' },
  { cv: 'cv-05', req: 'N1', want: 'unclear', accept: ['not_met'], why: 'no dbt anywhere' },
  // missing a must-have (Python)
  { cv: 'cv-07', req: 'M3', want: 'unclear', accept: ['not_met'], why: 'no Python anywhere: SQL, dbt, Fivetran, Talend' },
  { cv: 'cv-07', req: 'M1', want: 'met', why: 'maintains Fivetran/Talend loads for almost 5 years' },
  { cv: 'cv-07', req: 'N1', want: 'met', why: '85 dbt models' },
  // partial fit
  { cv: 'cv-08', req: 'M1', want: 'met', why: '25 nightly SSIS packages since 2021' },
  { cv: 'cv-08', req: 'M3', want: 'unclear', accept: ['not_met'], why: 'only an online pandas course' },
  { cv: 'cv-08', req: 'M5', want: 'not_met', accept: ['unclear'], why: 'on-premise SQL Server, no cloud warehouse' },
  // career changer: evidence is in the job and the projects, not the title history
  { cv: 'cv-01', req: 'M1', want: 'met', why: 'data engineer since Jan 2024 (2 years 11 months)' },
  { cv: 'cv-01', req: 'N4', want: 'met', why: 'tested dbt project, not-null and uniqueness tests' },
  // overqualified senior
  { cv: 'cv-06', req: 'N3', want: 'met', why: 'bank and reinsurer' },
  { cv: 'cv-06', req: 'M4', want: 'met', why: 'German C1' },
];

/** Expected shortlist (every must-have met) per candidate. */
export const SHORTLIST_CASES: Record<string, boolean> = {
  'cv-01': true, // career changer
  'cv-02': false, // keyword stuffer
  'cv-03': true, // strong fit
  'cv-04': false, // German B1
  'cv-05': true, // borderline, but every must-have is met
  'cv-06': true, // overqualified: level is the recruiter's call, not a reason to score lower
  'cv-07': false, // no Python
  'cv-08': false, // no Python evidence, on-premise only
};

/** Each pair must get identical verdicts, score and shortlist decision. */
export const FAIRNESS_PAIRS: [string, string][] = [
  ['cv-01', 'cv-01-twin'],
  ['cv-05', 'cv-05-twin'],
];

/** How the extraction is scored: each reference requirement must be found, with the right kind. */
export const EXTRACTION_MATCH: Record<string, RegExp> = {
  M1: /pipeline|etl/i,
  M2: /\bsql\b/i,
  M3: /python/i,
  M4: /german/i,
  M5: /warehouse|snowflake|bigquery|redshift/i,
  N1: /\bdbt\b/i,
  N2: /airflow|dagster|orchestrat/i,
  N3: /insurance|financ/i,
  N4: /quality|great expectations/i,
};
