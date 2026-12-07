// The shape of evals/results.json (written by evals/run.ts, shown in the page's Evals tab).

export interface RunMetrics {
  verdictCorrect: number;
  /** the model's own verdicts, before the evidence check changed anything */
  verdictCorrectBeforeCheck: number;
  verdictTotal: number;
  shortlistCorrect: number;
  shortlistTotal: number;
  claims: number;
  removed: number;
  downgraded: number;
  noteSentencesRemoved: number;
  fairnessFlips: number;
  fairnessPairs: number;
  identicalTexts: number;
  extractionFound: number;
  extractionTotal: number;
  extractionExtra: number;
  extractionAttempts: number;
  cost: number;
  cvs: number;
  medianCvMs: number;
  runMs: number;
  errors: string[];
  misses: string[];
}

export interface ModelResult {
  id: string;
  label: string;
  mock: boolean;
  date: string;
  runs: RunMetrics[];
}

export interface EvalResults {
  updated: string;
  models: ModelResult[];
}
