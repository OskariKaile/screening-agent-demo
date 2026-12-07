// The mock model: answers every call with the hand-written answers in src/data/mock-answers.ts.
// Same interface as the live model, so the whole pipeline (redaction, checks, scoring, notes,
// fairness, evals) runs exactly as in live mode, just without a key. Clearly labelled "mock".

import { TWINS } from '../data/dataset.ts';
import { MOCK_NOTES, MOCK_REQUIREMENTS, MOCK_VERDICTS } from '../data/mock-answers.ts';
import type { Llm } from './types.ts';

export const MOCK_MODEL = 'mock (hand-written answers)';

/** A twin gets its original's answers: after redaction the model would see the same text. */
const ORIGINAL: Record<string, string> = Object.fromEntries(TWINS.map((t) => [t.id, t.twinOf!]));

export function mockLlm(opts: { delayMs?: number } = {}): Llm {
  return async (call) => {
    const started = Date.now();
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    const cv = call.cvId ? (ORIGINAL[call.cvId] ?? call.cvId) : '';
    let text: string | undefined;
    if (call.step === 'requirements') {
      const answers = MOCK_REQUIREMENTS[call.jobId];
      text = answers?.[Math.min(call.attempt, answers.length) - 1];
    } else if (call.step === 'verdicts') {
      const v = MOCK_VERDICTS[call.jobId]?.[cv];
      if (v) text = JSON.stringify({ verdicts: Object.entries(v).map(([id, [verdict, quote]]) => ({ id, verdict, quote })) });
    } else {
      const n = MOCK_NOTES[call.jobId]?.[cv];
      if (n) text = JSON.stringify({ note: n[0], claims_met: n[1] });
    }
    if (text === undefined) throw new Error(`mock: no recorded answer for ${call.step} / ${call.jobId} / ${call.cvId ?? '-'}`);
    return { text, model: MOCK_MODEL, ms: Date.now() - started, cost: 0 };
  };
}
