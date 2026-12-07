// The live model: one chat call through OpenRouter. Used by the Worker and the eval runner, so
// both run the exact same prompts. The key never reaches the browser.

import type { Llm, LlmCall, LlmReply } from './types.ts';

// Same choice as in my earlier demo, where both were measured on an eval set: DeepSeek V4.1 Flash
// with reasoning "low" (reasoning off was unreliable for it), and Claude Haiku 5.5 as the backup
// when it fails or times out. Run `npm run eval` to measure them on this task.
export const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash';
export const DEFAULT_REASONING = 'low';
export const FALLBACK_MODEL = 'anthropic/claude-haiku-5.5';

export interface ModelOptions {
  apiKey: string;
  model?: string;
  /** reasoning effort for OpenRouter, e.g. "low"; undefined = the model's default */
  reasoning?: string;
  timeoutMs?: number;
  /** a short app name OpenRouter shows in its logs */
  title?: string;
}

export async function chat(call: LlmCall, opts: ModelOptions): Promise<LlmReply> {
  const model = opts.model ?? DEFAULT_MODEL;
  const started = Date.now();
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${opts.apiKey}`,
      'content-type': 'application/json',
      'x-title': opts.title ?? 'Screening agent (demo)',
    },
    body: JSON.stringify({
      model,
      messages: call.messages,
      temperature: 0,
      // generous: reasoning tokens count against max_tokens, and a cut-off answer comes back empty
      max_tokens: call.maxTokens,
      response_format: { type: 'json_object' },
      usage: { include: true },
      ...(opts.reasoning ? { reasoning: { effort: opts.reasoning } } : {}),
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
  });
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as any;
  const text: string = data.choices?.[0]?.message?.content ?? '';
  if (!text) throw new Error(`empty answer (${data.choices?.[0]?.finish_reason ?? 'no choices'})`);
  return {
    text,
    model: data.model ?? model,
    ms: Date.now() - started,
    cost: Number(data.usage?.cost ?? 0),
    inputTokens: data.usage?.prompt_tokens,
    outputTokens: data.usage?.completion_tokens,
  };
}

/** A live model, optionally with a backup that answers when the main model fails or times out. */
export function openRouter(opts: ModelOptions & { fallback?: string }): Llm {
  return async (call) => {
    try {
      return await chat(call, opts);
    } catch (err) {
      if (!opts.fallback || opts.fallback === opts.model) throw err;
      console.error(`${opts.model ?? DEFAULT_MODEL} failed (${String(err).slice(0, 120)}), trying ${opts.fallback}`);
      return chat(call, { ...opts, model: opts.fallback, reasoning: undefined });
    }
  };
}

/** "vendor/model@low" -> { model, reasoning } (the eval runner's command-line format) */
export function parseModelSpec(spec: string): { model: string; reasoning?: string } {
  const [model, reasoning] = spec.split('@');
  return reasoning ? { model, reasoning } : { model };
}
