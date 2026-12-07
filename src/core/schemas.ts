// Every model answer is JSON and is validated with zod before anything uses it. A bad answer
// (not JSON, or the wrong shape) is rejected and the model is asked once more, with the error.
// A second bad answer is an error: the pipeline never guesses what the model meant.

import { z } from 'zod';
import type { CallLog, CallRecord, Kind, Llm, LlmCall, Requirement } from './types.ts';

const requirementItem = z.object({
  label: z.string().trim().min(1).max(60),
  text: z.string().trim().min(1).max(300),
  keywords: z.array(z.string().trim().min(1).max(40)).min(1).max(6),
});

export const RequirementsAnswer = z.object({
  must_have: z.array(requirementItem).min(1).max(12),
  nice_to_have: z.array(requirementItem).max(12),
});

export const VerdictsAnswer = z.object({
  verdicts: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        verdict: z.enum(['met', 'not_met', 'unclear']),
        quote: z.string().max(600).default(''),
      }),
    )
    .min(1),
});

export const NoteAnswer = z.object({
  note: z.string().trim().min(1).max(800),
  claims_met: z.array(z.string()).default([]),
});

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Parse a model answer: tolerate a ```json fence or text around the object, then validate. */
export function parseJsonAnswer<T>(text: string, schema: z.ZodType<T>): ParseResult<T> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? text;
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: 'the answer contains no JSON object' };
  let data: unknown;
  try {
    data = JSON.parse(fenced.slice(start, end + 1));
  } catch (err) {
    return { ok: false, error: `the answer is not valid JSON (${(err as Error).message.slice(0, 80)})` };
  }
  const parsed = schema.safeParse(data);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issues = parsed.error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ');
  return { ok: false, error: `wrong shape: ${issues}` };
}

/**
 * Ask for JSON, validate it, and on a bad answer ask exactly once more, telling the model what
 * was wrong. Every attempt is logged in `log`. Throws if the second answer is bad too.
 */
export async function askJson<T>(
  llm: Llm,
  call: Omit<LlmCall, 'attempt'>,
  schema: z.ZodType<T>,
  log: CallLog[],
  record?: (r: CallRecord) => void,
): Promise<T> {
  let messages = call.messages;
  let lastError = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const startedAt = Date.now();
    let reply;
    try {
      reply = await llm({ ...call, messages, attempt });
    } catch (err) {
      // a failed call (timeout, HTTP error, empty answer) also gets exactly one more try
      const error = String(err).slice(0, 300);
      log.push({ step: call.step, model: 'error', attempt, ok: false, ms: Date.now() - startedAt, cost: 0, error, startedAt });
      record?.({ step: call.step, attempt, messages, error, startedAt, endedAt: Date.now() });
      if (attempt === 2) throw err;
      lastError = error;
      continue;
    }
    const parsed = parseJsonAnswer(reply.text, schema);
    const error = parsed.ok ? undefined : parsed.error;
    log.push({
      step: call.step,
      model: reply.model,
      attempt,
      ok: parsed.ok,
      ms: reply.ms,
      cost: reply.cost,
      inputTokens: reply.inputTokens,
      outputTokens: reply.outputTokens,
      error,
      startedAt,
    });
    record?.({ step: call.step, attempt, messages, reply, error, startedAt, endedAt: Date.now() });
    if (parsed.ok) return parsed.value;
    lastError = parsed.error;
    messages = [
      ...call.messages,
      { role: 'assistant', content: reply.text.slice(0, 4000) },
      { role: 'user', content: `Your answer was rejected: ${parsed.error}. Reply again with only the JSON object, in exactly the requested shape.` },
    ];
  }
  throw new Error(`${call.step}: invalid answer twice (${lastError})`);
}

/**
 * Requirements that name a protected attribute are never screened for, whatever the ad says.
 * Note: "native speaker" is a common proxy for origin, so it is dropped too; a language LEVEL
 * ("German C1") is fine.
 */
const PROTECTED =
  /\b(?:age[ds]?|aged|years old|young|gender|male|female|man|woman|nationality|citizen(?:ship)?|national origin|ethnic\w*|race|religio\w*|married|marital|pregnan\w*|children|family status|good health|health status|medical condition|disabilit\w*|native(?:[ -]\w+)? speaker|mother tongue|muttersprache)\b/i;

export function isProtected(text: string): boolean {
  return PROTECTED.test(text);
}

/** Turn a validated answer into requirements with ids assigned by code: M1.. and N1.. */
export function toRequirements(answer: z.infer<typeof RequirementsAnswer>): { requirements: Requirement[]; dropped: string[] } {
  const dropped: string[] = [];
  const build = (items: z.infer<typeof requirementItem>[], kind: Kind, prefix: string) =>
    items
      .filter((it) => {
        if (isProtected(`${it.label} ${it.text}`)) {
          dropped.push(it.text);
          return false;
        }
        return true;
      })
      .map((it, i): Requirement => ({
        id: `${prefix}${i + 1}`,
        kind,
        label: it.label,
        text: it.text,
        keywords: [...new Set(it.keywords.map((k) => k.toLowerCase()))],
      }));
  return { requirements: [...build(answer.must_have, 'must', 'M'), ...build(answer.nice_to_have, 'nice', 'N')], dropped };
}
