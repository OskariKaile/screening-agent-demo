import { describe, expect, it } from 'vitest';
import { NoteAnswer, RequirementsAnswer, VerdictsAnswer, askJson, isProtected, parseJsonAnswer, toRequirements } from '../src/core/schemas.ts';
import type { CallLog, Llm } from '../src/core/types.ts';

const good = { verdicts: [{ id: 'M1', verdict: 'met', quote: 'Built 14 Python jobs' }] };

describe('parseJsonAnswer', () => {
  it('accepts plain JSON, a ```json fence and text around the object', () => {
    expect(parseJsonAnswer(JSON.stringify(good), VerdictsAnswer).ok).toBe(true);
    expect(parseJsonAnswer('```json\n' + JSON.stringify(good) + '\n```', VerdictsAnswer).ok).toBe(true);
    expect(parseJsonAnswer('Sure! ' + JSON.stringify(good) + ' Hope that helps.', VerdictsAnswer).ok).toBe(true);
  });

  it('rejects broken JSON and says why', () => {
    const r = parseJsonAnswer('{"verdicts": [ {"id": "M1", ', VerdictsAnswer);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/not valid JSON|no JSON object/);
    expect(parseJsonAnswer('I cannot help with that.', VerdictsAnswer)).toEqual({ ok: false, error: 'the answer contains no JSON object' });
  });

  it('rejects the wrong shape with the path of the problem', () => {
    const r = parseJsonAnswer(JSON.stringify({ verdicts: [{ id: 'M1', verdict: 'yes', quote: '' }] }), VerdictsAnswer);
    expect(!r.ok && r.error).toMatch(/^wrong shape: verdicts\.0\.verdict/);
    const n = parseJsonAnswer(JSON.stringify({ must_have: [{ label: 'SQL', text: 'SQL' }], nice_to_have: [] }), RequirementsAnswer);
    expect(!n.ok && n.error).toMatch(/must_have\.0\.keywords/);
  });

  it('fills defaults for optional fields', () => {
    const r = parseJsonAnswer('{"note":"Fine."}', NoteAnswer);
    expect(r).toEqual({ ok: true, value: { note: 'Fine.', claims_met: [] } });
  });
});

describe('askJson: reject and retry once', () => {
  const scripted = (answers: string[]): Llm & { calls: { attempt: number; lastMessage: string }[] } => {
    const calls: { attempt: number; lastMessage: string }[] = [];
    const llm = (async (call) => {
      calls.push({ attempt: call.attempt, lastMessage: call.messages.at(-1)!.content });
      return { text: answers[call.attempt - 1], model: 'test', ms: 1, cost: 0.001 };
    }) as Llm & { calls: typeof calls };
    llm.calls = calls;
    return llm;
  };
  const call = { step: 'verdicts' as const, messages: [{ role: 'user' as const, content: 'go' }], maxTokens: 100, jobId: 'j' };

  it('returns the first answer when it is valid', async () => {
    const llm = scripted([JSON.stringify(good)]);
    const log: CallLog[] = [];
    expect(await askJson(llm, call, VerdictsAnswer, log)).toEqual(good);
    expect(log.map((l) => l.ok)).toEqual([true]);
  });

  it('retries once with the error, and accepts a valid second answer', async () => {
    const llm = scripted(['not json', JSON.stringify(good)]);
    const log: CallLog[] = [];
    expect(await askJson(llm, call, VerdictsAnswer, log)).toEqual(good);
    expect(log.map((l) => [l.attempt, l.ok])).toEqual([[1, false], [2, true]]);
    expect(llm.calls[1].lastMessage).toMatch(/rejected: the answer contains no JSON object/);
  });

  it('retries once when the call itself fails (timeout, empty answer)', async () => {
    let n = 0;
    const flaky: Llm = async () => {
      if (++n === 1) throw new Error('empty answer (length)');
      return { text: JSON.stringify(good), model: 'test', ms: 1, cost: 0 };
    };
    const log: CallLog[] = [];
    expect(await askJson(flaky, call, VerdictsAnswer, log)).toEqual(good);
    expect(log.map((l) => [l.attempt, l.ok])).toEqual([[1, false], [2, true]]);
    const down: Llm = async () => {
      throw new Error('timeout');
    };
    await expect(askJson(down, call, VerdictsAnswer, [])).rejects.toThrow('timeout');
  });

  it('gives up after the second bad answer', async () => {
    const llm = scripted(['nope', '{"verdicts": []}']);
    const log: CallLog[] = [];
    await expect(askJson(llm, call, VerdictsAnswer, log)).rejects.toThrow(/invalid answer twice/);
    expect(log).toHaveLength(2);
  });
});

describe('requirements', () => {
  it('assigns ids in code and drops requirements about protected attributes', () => {
    const { requirements, dropped } = toRequirements({
      must_have: [
        { label: 'SQL', text: 'Strong SQL', keywords: ['SQL'] },
        { label: 'Age', text: 'Aged between 25 and 35', keywords: ['age'] },
        { label: 'German', text: 'German at B2 level', keywords: ['german'] },
      ],
      nice_to_have: [{ label: 'Native', text: 'Native German speaker', keywords: ['german'] }],
    });
    expect(requirements.map((r) => [r.id, r.kind, r.label])).toEqual([
      ['M1', 'must', 'SQL'],
      ['M2', 'must', 'German'],
    ]);
    expect(requirements[0].keywords).toEqual(['sql']);
    expect(dropped).toEqual(['Aged between 25 and 35', 'Native German speaker']);
  });

  it('does not treat job-relevant wording as protected', () => {
    for (const ok of ['German at B2 level or higher', 'Experience in health insurance', '3 years of SQL', 'Strong SQL']) expect(isProtected(ok), ok).toBe(false);
  });
});
