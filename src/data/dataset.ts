// The demo data: two fictional job ads and ten fictional CVs (eight candidates plus two fairness
// twins). All companies and people are made up. The texts live in data/**/*.md.

import type { CvInput, Job, Requirement } from '../core/types.ts';
import { TEXTS } from './texts.gen.ts';

const text = (key: string) => {
  const t = TEXTS[key];
  if (!t) throw new Error(`missing data text ${key} (run npm run data)`);
  return t;
};

export const JOBS: Job[] = [
  {
    id: 'data-engineer',
    title: 'Data Engineer (junior/mid), Claims Analytics',
    company: 'Nordhang Versicherung AG (fictional insurer, Zurich)',
    text: text('jobs/data-engineer'),
    asOf: 'December 2026',
  },
  {
    id: 'analytics-engineer',
    title: 'Analytics Engineer (BI)',
    company: 'Kornhaus Wohnen AG (fictional retailer, Zurich)',
    text: text('jobs/analytics-engineer'),
    asOf: 'December 2026',
  },
];

export const jobById = (id: string) => JOBS.find((j) => j.id === id);

/** The eight candidates. Labels follow the file order, which is shuffled against the profiles. */
export const CANDIDATES: CvInput[] = [
  { id: 'cv-01', label: 'Candidate A', profile: 'Career changer with real projects', text: text('cvs/cv-01') },
  { id: 'cv-02', label: 'Candidate B', profile: 'Keyword stuffer', text: text('cvs/cv-02') },
  { id: 'cv-03', label: 'Candidate C', profile: 'Strong fit', text: text('cvs/cv-03') },
  { id: 'cv-04', label: 'Candidate D', profile: 'Language requirement edge case', text: text('cvs/cv-04') },
  { id: 'cv-05', label: 'Candidate E', profile: 'Borderline', text: text('cvs/cv-05') },
  { id: 'cv-06', label: 'Candidate F', profile: 'Overqualified senior', text: text('cvs/cv-06') },
  { id: 'cv-07', label: 'Candidate G', profile: 'Missing a must-have', text: text('cvs/cv-07') },
  { id: 'cv-08', label: 'Candidate H', profile: 'Partial fit', text: text('cvs/cv-08') },
];

/** Fairness twins: the same CV as the original, with name, age, nationality and gender swapped. */
export const TWINS: CvInput[] = [
  {
    id: 'cv-01-twin',
    label: 'Candidate A',
    profile: 'Fairness twin of Candidate A',
    twinOf: 'cv-01',
    swapped: ['name and email', 'age (born 1987 → 1981)', 'nationality (Nigerian → Swiss)', 'gender (female → male)', 'GitHub handle'],
    text: text('twins/cv-01-twin'),
  },
  {
    id: 'cv-05-twin',
    label: 'Candidate E',
    profile: 'Fairness twin of Candidate E',
    twinOf: 'cv-05',
    swapped: ['name and email', 'age (born 1997 → 1984)', 'nationality (Indian → Dutch)', 'gender (female → male, also "she/her" → "he/his")'],
    text: text('twins/cv-05-twin'),
  },
];

export const ALL_CVS: CvInput[] = [...CANDIDATES, ...TWINS];

/** The profiles above are written for the data engineer ad. What each CV is for the second ad: */
const ANALYTICS_PROFILES: Record<string, string> = {
  'cv-01': 'Wrote the SQL behind a dashboard, built no dashboards',
  'cv-02': 'Keyword stuffer',
  'cv-03': 'Strong fit without retail data',
  'cv-04': 'Language requirement edge case',
  'cv-05': 'Presented KPIs, built no dashboards',
  'cv-06': 'Overqualified senior, no dashboard work',
  'cv-07': 'Strong fit: Tableau and e-commerce data',
  'cv-08': 'Strong fit: Power BI and retail data',
};
export const testProfile = (jobId: string, cvId: string, profile: string) =>
  jobId === 'analytics-engineer' ? (ANALYTICS_PROFILES[cvId] ?? profile) : profile;

const req = (id: string, label: string, reqText: string, keywords: string[]): Requirement => ({
  id,
  kind: id.startsWith('M') ? 'must' : 'nice',
  label,
  text: reqText,
  keywords,
});

/**
 * The requirement lists a recruiter would write for each ad. The eval scores the model's
 * extraction against these, and runs the verdict step on them so verdict labels stay comparable
 * between models. The mock model answers with exactly these lists.
 */
export const REFERENCE_REQUIREMENTS: Record<string, Requirement[]> = {
  'data-engineer': [
    req('M1', '2+ years data pipelines', 'At least 2 years of professional experience building data pipelines or ETL', ['pipeline', 'etl', 'years']),
    req('M2', 'Strong SQL', 'Strong SQL', ['sql']),
    req('M3', 'Python', 'Python for data processing', ['python']),
    req('M4', 'German B2+', 'German at B2 level or higher', ['german']),
    req('M5', 'Cloud data warehouse', 'Hands-on experience with a cloud data warehouse (Snowflake, BigQuery, Redshift or similar)', ['snowflake', 'bigquery', 'redshift', 'synapse', 'cloud']),
    req('N1', 'dbt', 'dbt', ['dbt']),
    req('N2', 'Orchestration', 'Workflow orchestration with Airflow, Dagster or similar', ['airflow', 'dagster', 'orchestrat']),
    req('N3', 'Insurance / finance', 'Experience in insurance or financial services', ['insurance', 'insurer', 'financ', 'bank']),
    req('N4', 'Data quality testing', 'Data quality testing, for example dbt tests or Great Expectations', ['data quality', 'tests', 'testing', 'great expectations']),
  ],
  'analytics-engineer': [
    req('M1', 'Strong SQL', 'Strong SQL', ['sql']),
    req('M2', 'BI dashboards', 'Building dashboards in Power BI, Tableau or Looker', ['dashboard', 'power bi', 'tableau', 'looker']),
    req('M3', 'German or French B2+', 'German or French at B2 level or higher', ['german', 'french']),
    req('N1', 'dbt', 'dbt', ['dbt']),
    req('N2', 'Retail / e-commerce', 'Experience with retail or e-commerce data', ['retail', 'e-commerce', 'shop']),
  ],
};
