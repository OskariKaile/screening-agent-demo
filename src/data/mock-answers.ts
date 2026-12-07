// MOCK MODE: hand-written answers in the exact JSON shape the model must return. They are NOT
// model output. They let the page, the tests and the eval runner work without an API key.
//
// A few are deliberately wrong, the way real models go wrong, so the checks have something to do:
//   - requirements, data-engineer, first attempt: "keywords" missing -> zod rejects it, retry once
//   - cv-02 M2: a quote that is not in the CV (invented)              -> claim removed
//   - cv-02 M3, M5: "met" with a quote from the skills list only       -> lowered to unclear
//   - cv-06 N3: a paraphrased quote                                    -> claim removed
//   - cv-06 M2 (analytics ad): an invented quote                       -> claim removed
//   - cv-02 note: one sentence claims SQL, which was not verified     -> sentence removed
//   - cv-07 M1: a quote that skips words with "..."                    -> accepted, two highlights

import type { Verdict } from '../core/types.ts';
import { REFERENCE_REQUIREMENTS } from './dataset.ts';

type V = [Verdict, string];
const u: V = ['unclear', ''];

const requirementsAnswer = (jobId: string, dropKeywords = false) => {
  const list = REFERENCE_REQUIREMENTS[jobId];
  const item = (r: (typeof list)[number]) => (dropKeywords ? { label: r.label, text: r.text } : { label: r.label, text: r.text, keywords: r.keywords });
  return {
    must_have: list.filter((r) => r.kind === 'must').map(item),
    nice_to_have: list.filter((r) => r.kind === 'nice').map(item),
  };
};

/** Answers per attempt: [first try, retry]. */
export const MOCK_REQUIREMENTS: Record<string, string[]> = {
  'data-engineer': [
    `Here are the requirements from the ad:\n${JSON.stringify(requirementsAnswer('data-engineer', true))}`,
    JSON.stringify(requirementsAnswer('data-engineer')),
  ],
  'analytics-engineer': [JSON.stringify(requirementsAnswer('analytics-engineer'))],
};

export const MOCK_VERDICTS: Record<string, Record<string, Record<string, V>>> = {
  'data-engineer': {
    'cv-01': {
      M1: ['met', 'Data Engineer, Tessaro Logistik AG (Winterthur) · Jan 2024 – present (2 years 11 months)'],
      M2: ['met', 'Wrote the SQL transformations behind the delivery-delay dashboard, including window functions for late-scan detection'],
      M3: ['met', 'Built and maintain 14 Python ingestion jobs that load shipment and warehouse scan data into BigQuery every hour.'],
      M4: ['met', 'German: C1 (Goethe-Zertifikat C1, 2016)'],
      M5: ['met', 'load shipment and warehouse scan data into BigQuery every hour'],
      N1: ['met', 'Introduced dbt in 2025 and moved 60 models from scheduled SQL scripts into a tested dbt project.'],
      N2: ['met', 'Schedule and monitor all jobs with Airflow (Cloud Composer).'],
      N3: u,
      N4: ['met', 'builds dbt models with not-null and uniqueness tests'],
    },
    'cv-02': {
      M1: ['not_met', 'IT Support Specialist, Gerber & Linth Treuhand AG (Zurich)'],
      M2: ['met', 'Wrote complex SQL queries for the finance team'],
      M3: ['met', 'Python, SQL, Snowflake, BigQuery'],
      M4: ['met', 'German (native)'],
      M5: ['met', 'Snowflake, BigQuery, Databricks'],
      N1: ['unclear', 'dbt, Airflow, Spark'],
      N2: u,
      N3: u,
      N4: u,
    },
    'cv-03': {
      M1: ['met', 'Data Engineer, Aarewell Krankenkasse (health insurer, Bern) · Jun 2022 – present (4 years 6 months)'],
      M2: ['met', 'Write and tune SQL for actuaries and the fraud team; cut the monthly reserving query from 2 hours to 11 minutes.'],
      M3: ['met', 'Python loaders that move 2 million claims a month from the core system into Snowflake.'],
      M4: ['met', 'German: C1 (used daily at work)'],
      M5: ['met', 'Python loaders that move 2 million claims a month from the core system into Snowflake'],
      N1: ['met', 'Rebuilt the claims data model in dbt (140 models)'],
      N2: ['met', 'Run all pipelines in Airflow, with alerts to the team channel.'],
      N3: ['met', 'Aarewell Krankenkasse (health insurer, Bern)'],
      N4: ['met', 'with tests on every source and key model; failed tests stop the load before analysts see bad data.'],
    },
    'cv-04': {
      M1: ['met', 'Data Engineer, Sava Software d.o.o. (Belgrade) · Jan 2021 – Feb 2024'],
      M2: ['met', 'Wrote the SQL for monthly settlement reports.'],
      M3: ['met', 'Build Python and SQL pipelines on Azure'],
      M4: ['not_met', 'German: B1 (Goethe-Zertifikat B1, 2025), B2 course in progress'],
      M5: ['met', 'loaded into Snowflake every 15 minutes'],
      N1: ['met', 'Wrote dbt models and dbt tests for the billing data mart.'],
      N2: ['met', 'Orchestrate all jobs with Dagster.'],
      N3: ['met', 'Built ETL jobs in Python and PostgreSQL for a payments client'],
      N4: ['met', 'dbt tests for the billing data mart'],
    },
    'cv-05': {
      M1: ['met', 'Data Engineer, Rheinbogen Pharma Logistics (Basel) · Oct 2024 – present (2 years 2 months)'],
      M2: ['met', 'Write SQL views for the quality team and fixed slow joins on the main shipment table.'],
      M3: ['met', 'Build Python pipelines that load temperature-sensor data from shipments into Azure Synapse.'],
      M4: ['met', 'German: B2 (telc Deutsch B2, 2023)'],
      M5: ['met', 'load temperature-sensor data from shipments into Azure Synapse'],
      N1: u,
      N2: u,
      N3: u,
      N4: u,
    },
    'cv-06': {
      M1: ['met', 'Built the reinsurance data warehouse: Python ETL on Oracle, later migrated to Snowflake.'],
      M2: ['met', 'Still review SQL and Python code every week and step in on hard performance problems.'],
      M3: ['met', 'Python ETL on Oracle'],
      M4: ['met', 'German (C1)'],
      M5: ['met', "Leading a team of 12 engineers that runs the bank's Snowflake platform, 900 dbt models and 300 Airflow DAGs."],
      N1: ['met', '900 dbt models'],
      N2: ['met', '300 Airflow DAGs'],
      N3: ['met', 'Built the data warehouse for a reinsurer'],
      N4: ['met', 'Set up the data quality framework (Great Expectations and dbt tests) that all domain teams use.'],
    },
    'cv-07': {
      M1: ['met', 'Analytics Engineer, Kornblum Online AG (e-commerce, Zurich) · Feb 2022 – present (4 years 10 months) ... Load data from the shop system and the ERP with Fivetran and a Talend job that I maintain.'],
      M2: ['met', 'Own the order and returns data in Snowflake: 85 dbt models, all transformations in SQL.'],
      M3: u,
      M4: ['met', 'German (C1)'],
      M5: ['met', 'Own the order and returns data in Snowflake'],
      N1: ['met', '85 dbt models, all transformations in SQL'],
      N2: u,
      N3: u,
      N4: ['met', 'Added dbt tests and freshness checks; a failing test blocks the morning refresh.'],
    },
    'cv-08': {
      M1: ['met', 'Built and maintain 25 nightly SSIS packages that load sales and stock data into the on-premise SQL Server data warehouse.'],
      M2: ['met', 'Write complex SQL (CTEs, window functions) for the monthly margin report.'],
      M3: ['unclear', 'Python for Data Analysis (online course, 2024): basics of pandas'],
      M4: ['met', 'German (native)'],
      M5: ['not_met', 'on-premise SQL Server data warehouse'],
      N1: u,
      N2: u,
      N3: u,
      N4: u,
    },
  },
  'analytics-engineer': {
    'cv-01': {
      M1: ['met', 'Wrote the SQL transformations behind the delivery-delay dashboard'],
      M2: ['unclear', 'Wrote the SQL transformations behind the delivery-delay dashboard'],
      M3: ['met', 'German: C1 (Goethe-Zertifikat C1, 2016)'],
      N1: ['met', 'Introduced dbt in 2025 and moved 60 models from scheduled SQL scripts into a tested dbt project.'],
      N2: u,
    },
    'cv-02': {
      M1: ['unclear', 'SQL for Beginners'],
      M2: ['unclear', 'Power BI, Tableau'],
      M3: ['met', 'German (native)'],
      N1: u,
      N2: ['unclear', 'Advised customers on laptops and smartphones.'],
    },
    'cv-03': {
      M1: ['met', 'Write and tune SQL for actuaries and the fraud team'],
      M2: ['met', 'Built Power BI reports for the claims department'],
      M3: ['met', 'German: C1 (used daily at work)'],
      N1: ['met', 'Rebuilt the claims data model in dbt (140 models)'],
      N2: u,
    },
    'cv-04': {
      M1: ['met', 'Wrote the SQL for monthly settlement reports.'],
      M2: u,
      M3: ['not_met', 'German: B1 (Goethe-Zertifikat B1, 2025)'],
      N1: ['met', 'Wrote dbt models and dbt tests for the billing data mart.'],
      N2: u,
    },
    'cv-05': {
      M1: ['met', 'Write SQL views for the quality team and fixed slow joins on the main shipment table.'],
      M2: ['unclear', 'presented weekly KPIs'],
      M3: ['met', 'German: B2 (telc Deutsch B2, 2023)'],
      N1: u,
      N2: u,
    },
    'cv-06': {
      M1: ['met', 'Still review SQL and Python code every week'],
      M2: ['met', 'Built executive dashboards for the board'],
      M3: ['met', 'German (C1)'],
      N1: ['met', '900 dbt models'],
      N2: u,
    },
    'cv-07': {
      M1: ['met', '85 dbt models, all transformations in SQL'],
      M2: ['met', 'Built the Tableau dashboards the category managers open every morning.'],
      M3: ['met', 'German (C1)'],
      N1: ['met', 'Own the order and returns data in Snowflake: 85 dbt models'],
      N2: ['met', 'Analytics Engineer, Kornblum Online AG (e-commerce, Zurich)'],
    },
    'cv-08': {
      M1: ['met', 'Write complex SQL (CTEs, window functions) for the monthly margin report.'],
      M2: ['met', 'Built 30 Power BI dashboards for store managers.'],
      M3: ['met', 'German (native)'],
      N1: u,
      N2: ['met', 'BI Analyst, Säntis Möbel AG (furniture retailer, St. Gallen)'],
    },
  },
};

type N = [string, string[]];

export const MOCK_NOTES: Record<string, Record<string, N>> = {
  'data-engineer': {
    'cv-01': [
      'The candidate has almost three years as a data engineer, with Python ingestion jobs into BigQuery and the SQL transformations behind a delivery dashboard. German C1, dbt with not-null and uniqueness tests, and Airflow are all verified. No insurance or finance experience is shown.',
      ['M1', 'M2', 'M3', 'M4', 'M5', 'N1', 'N2', 'N4'],
    ],
    'cv-02': [
      'German is native. The CV lists many data tools and shows solid SQL work for a finance team. Python, Snowflake and the other tools appear only in the skills list, and the experience is IT support, with no verified pipeline work.',
      ['M4', 'M2'],
    ],
    'cv-03': [
      'Every must-have is verified: four and a half years of Python pipelines into Snowflake at a health insurer, SQL tuned for actuaries, and German C1. dbt, Airflow and tests on every source are also shown, and the insurance background fits the team.',
      ['M1', 'M2', 'M3', 'M4', 'M5', 'N1', 'N2', 'N3', 'N4'],
    ],
    'cv-04': [
      'Strong technical match: Python and SQL pipelines since 2021, Snowflake, dbt with tests and Dagster are all verified, plus ETL for a payments client. German is not met: the CV shows B1, with a B2 course in progress.',
      ['M1', 'M2', 'M3', 'M5', 'N1', 'N2', 'N3', 'N4'],
    ],
    'cv-05': [
      'Meets every must-have, most of them just at the bar: two years and two months of Python pipelines into Azure Synapse, SQL views and join tuning, and German B2. No dbt, orchestration tool, insurance background or data quality testing is shown.',
      ['M1', 'M2', 'M3', 'M4', 'M5'],
    ],
    'cv-06': [
      'Every must-have is verified, at a more senior level than this role asks for: the candidate leads a team of 12 engineers running a Snowflake platform with 900 dbt models and 300 Airflow DAGs, and still reviews SQL and Python code. German C1 and a data quality framework with Great Expectations are also shown.',
      ['M1', 'M2', 'M3', 'M4', 'M5', 'N1', 'N2', 'N4'],
    ],
    'cv-07': [
      'Nearly five years as an analytics engineer, loading data with Fivetran and Talend, with SQL and dbt in Snowflake, dbt tests and German C1 all verified. Python, a must-have, is not shown anywhere in the CV.',
      ['M1', 'M2', 'M4', 'M5', 'N1', 'N4'],
    ],
    'cv-08': [
      'Builds and maintains 25 nightly SSIS packages and writes complex SQL, and German is native. Python shows only as an online course, and the warehouse is on-premise, so the cloud data warehouse requirement is not met.',
      ['M1', 'M2', 'M4'],
    ],
  },
  'analytics-engineer': {
    'cv-01': [
      'SQL transformation work and German C1 are verified, as is dbt. Building dashboards in Power BI, Tableau or Looker is not shown: the CV mentions the SQL behind a dashboard, not the dashboard itself.',
      ['M1', 'M3', 'N1'],
    ],
    'cv-02': [
      'German is native. SQL shows only as a beginner course, and Power BI and Tableau appear only in the skills list, so the two technical must-haves are not shown.',
      ['M3'],
    ],
    'cv-03': [
      'SQL tuned for actuaries, Power BI reports for a claims department and German C1 are all verified, and dbt is a plus. No retail or e-commerce data is shown.',
      ['M1', 'M2', 'M3', 'N1'],
    ],
    'cv-04': ['SQL and dbt are verified. Dashboard work is not shown, and German is at B1, below the B2 the role asks for.', ['M1', 'N1']],
    'cv-05': ['SQL views and join tuning plus German B2 are verified. Dashboard building is unclear: the CV only mentions presenting weekly KPIs.', ['M1', 'M3']],
    'cv-06': ['SQL and German C1 are verified, and dbt at a large scale. No dashboard work in Power BI, Tableau or Looker is shown.', ['M1', 'M3', 'N1']],
    'cv-07': [
      'A close match: SQL and dbt on e-commerce order data, the Tableau dashboards category managers open every morning, and German C1 are all verified.',
      ['M1', 'M2', 'M3', 'N1', 'N2'],
    ],
    'cv-08': [
      'Complex SQL, 30 Power BI dashboards for store managers and native German are verified, and the furniture retail background fits. No dbt is shown.',
      ['M1', 'M2', 'M3', 'N2'],
    ],
  },
};
