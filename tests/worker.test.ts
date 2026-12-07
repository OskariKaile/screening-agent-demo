// The Worker's live path without a network: OpenRouter is replaced by a fake that answers with
// the mock fixtures, and the Durable Object guard runs on an in-memory storage.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockLlm } from '../src/core/mock.ts';
import { NOTE_SYSTEM, REQUIREMENTS_SYSTEM } from '../src/core/prompts.ts';
import type { RunEvent, Step } from '../src/core/types.ts';
import { CANDIDATES } from '../src/data/dataset.ts';
import worker, { Guard, LIMITS } from '../worker/index.ts';

function fakeGuardNamespace() {
  const data = new Map<string, unknown>();
  const guard = new Guard({ storage: { get: async (k: string) => data.get(k) as any, put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)) } });
  return { idFromName: () => 'global', get: () => ({ fetch: (url: string, init?: RequestInit) => guard.fetch(new Request(url, init)) }) };
}

/** Pretend to be OpenRouter: work out which call this is and answer with the mock fixture. */
const mock = mockLlm();
let openRouterCalls = 0;
async function fakeOpenRouter(_url: string, init: RequestInit): Promise<Response> {
  openRouterCalls++;
  const body = JSON.parse(init.body as string) as { model: string; messages: { role: string; content: string }[] };
  const [system, user] = body.messages;
  const step: Step = system.content === REQUIREMENTS_SYSTEM ? 'requirements' : system.content === NOTE_SYSTEM ? 'note' : 'verdicts';
  const label = user.content.match(/Candidate [A-H]/)?.[0];
  const cvId = CANDIDATES.find((c) => c.label === label)?.id;
  const reply = await mock({ step, messages: body.messages as any, attempt: body.messages.length > 2 ? 2 : 1, maxTokens: 0, jobId: 'data-engineer', cvId });
  return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: reply.text } }], usage: { cost: 0.0001, prompt_tokens: 100, completion_tokens: 50 } }));
}

async function screen(env: Record<string, unknown>, ip = '203.0.113.7') {
  const pending: Promise<unknown>[] = [];
  const res = await worker.fetch(
    new Request('http://127.0.0.1:4240/api/screen', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ jobId: 'data-engineer' }) }),
    env as any,
    { waitUntil: (p) => void pending.push(p) },
  );
  const events = res.ok ? ((await res.text()).trim().split('\n').map((l) => JSON.parse(l)) as RunEvent[]) : [];
  await Promise.all(pending);
  return { res, events };
}

afterEach(() => vi.unstubAllGlobals());

describe('worker: live runs, cache and limits', () => {
  it('streams a live run, then answers the same request from the cache', async () => {
    vi.stubGlobal('fetch', vi.fn(fakeOpenRouter));
    const env = { OPENROUTER_API_KEY: 'test-not-a-key', GUARD: fakeGuardNamespace() };
    openRouterCalls = 0;

    const first = await screen(env);
    expect(first.res.headers.get('content-type')).toMatch(/ndjson/);
    expect(first.events[0].type).toBe('start');
    expect(first.events.filter((e) => e.type === 'candidate')).toHaveLength(10);
    const done = first.events.at(-1)!;
    expect(done.type).toBe('done');
    if (done.type !== 'done') return;
    expect(done.run.mode).toBe('live');
    expect(done.run.totals.removed).toBe(2);
    expect(openRouterCalls).toBe(2 + 2 * 10); // extraction + retry, then verdicts + note per CV

    const second = await screen(env);
    expect(second.events).toHaveLength(1);
    expect(second.events[0]).toMatchObject({ type: 'done', cached: true });
    expect(openRouterCalls).toBe(22); // no new model calls
  });

  it('limits new runs per visitor per minute', async () => {
    vi.stubGlobal('fetch', vi.fn(fakeOpenRouter));
    const GUARD = fakeGuardNamespace();
    // a different model name each time = a new cache key = a new paid run
    const results = [];
    for (let i = 0; i < LIMITS.runsPerMinute + 1; i++) results.push((await screen({ OPENROUTER_API_KEY: 'x', MODEL: `test/model-${i}`, FALLBACK_MODEL: '', GUARD })).res.status);
    expect(results).toEqual([...Array(LIMITS.runsPerMinute).fill(200), 429]);
    // another visitor is not affected
    expect((await screen({ OPENROUTER_API_KEY: 'x', MODEL: 'test/model-x', FALLBACK_MODEL: '', GUARD }, '198.51.100.1')).res.status).toBe(200);
  });

  it('refuses live runs without a key, and calls from other sites', async () => {
    const env = { GUARD: fakeGuardNamespace() };
    expect((await screen(env)).res.status).toBe(503);
    const res = await worker.fetch(new Request('http://127.0.0.1:4240/api/status', { headers: { origin: 'https://elsewhere.example' } }), env as any, { waitUntil: () => {} });
    expect(res.status).toBe(403);
  });

  it('answers the GitHub Pages page with CORS headers, and sends other paths to the page', async () => {
    const env = { OPENROUTER_API_KEY: 'x', GUARD: fakeGuardNamespace() };
    const ctx = { waitUntil: () => {} };
    const page = 'https://oskarikaile.github.io/screening-agent-demo/';
    const origin = new URL(page).origin;
    const api = 'https://screening-agent-demo.example.workers.dev';

    const preflight = await worker.fetch(new Request(`${api}/api/screen`, { method: 'OPTIONS', headers: { origin } }), env as any, ctx);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);
    expect(preflight.headers.get('access-control-allow-headers')).toBe('content-type');

    const status = await worker.fetch(new Request(`${api}/api/status`, { headers: { origin } }), env as any, ctx);
    expect(status.status).toBe(200);
    expect(status.headers.get('access-control-allow-origin')).toBe(origin);
    expect(((await status.json()) as { live: boolean }).live).toBe(true);

    const other = await worker.fetch(new Request(`${api}/some/page?x=1`), env as any, ctx);
    expect(other.status).toBe(301);
    expect(other.headers.get('location')).toBe(`${page}some/page?x=1`);
  });
});
