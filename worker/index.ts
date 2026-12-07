// Cloudflare Worker: the API behind the page, for LIVE mode. Mock mode runs in the browser and
// never calls it. The OpenRouter key lives here (.dev.vars locally, a secret when deployed),
// never in the browser. The page itself is on GitHub Pages (PAGE below).
//
//   GET  /api/status            -> { live, model, fallback, langfuse }
//   POST /api/screen { jobId }  -> NDJSON stream of RunEvents (src/core/types.ts), ending in "done"
//   anything else               -> 301 to the same path on the page
//
// Locally, `npm run dev` serves the built page from dist/ on the same origin, before this code runs.
//
// Spam and cost guard: every live run passes one Durable Object ("Guard"). It is a single
// instance for the whole world, so the limits are exact however many connections a script opens:
//   - 20 requests a minute per visitor, cached or not,
//   - 2 new (uncached) runs a minute and 10 a day per visitor,
//   - 100 new runs a day in total: a hard ceiling on the daily bill (one run = ~21 model calls).
// A run that finished without errors is cached (same prompts, model, ad and CVs), so asking
// again costs nothing.

import { createTracer } from '../src/core/langfuse.ts';
import { DEFAULT_MODEL, DEFAULT_REASONING, FALLBACK_MODEL, openRouter } from '../src/core/llm.ts';
import { runScreening } from '../src/core/pipeline.ts';
import { NOTE_SYSTEM, REQUIREMENTS_SYSTEM, VERDICTS_SYSTEM } from '../src/core/prompts.ts';
import type { RunEvent, ScreeningRun } from '../src/core/types.ts';
import { ALL_CVS, jobById } from '../src/data/dataset.ts';
import { TEXTS } from '../src/data/texts.gen.ts';

export const LIMITS = { perMinute: 20, runsPerMinute: 2, runsPerDay: 10, runsTotalPerDay: 100 };

/** The public page. This Worker's own address only redirects there. */
const PAGE = 'https://oskarikaile.github.io/screening-agent-demo/';
/** Other sites whose pages may call the API (local dev calls it from the same origin). */
const ALLOWED_ORIGINS = [new URL(PAGE).origin];

// Minimal types for the bits of the Workers runtime used here (keeps the DOM types intact).
interface DOStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
}
interface DOState { storage: DOStorage }
interface DOStub { fetch(url: string, init?: RequestInit): Promise<Response> }
interface DONamespace { idFromName(name: string): unknown; get(id: unknown): DOStub }
interface Ctx { waitUntil(p: Promise<unknown>): void }

interface Env {
  OPENROUTER_API_KEY?: string;
  /** optional overrides; the defaults live in src/core/llm.ts */
  MODEL?: string;
  MODEL_REASONING?: string;
  /** tried when MODEL fails or times out; "" = no backup */
  FALLBACK_MODEL?: string;
  LANGFUSE_PUBLIC_KEY?: string;
  LANGFUSE_SECRET_KEY?: string;
  LANGFUSE_BASEURL?: string;
  /** Langfuse's own name for the same setting; either works */
  LANGFUSE_BASE_URL?: string;
  GUARD: DONamespace;
}

type Verdict = { ok: true } | { cached: ScreeningRun } | { deny: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/** FNV-1a: a short id for the prompts + data, so a change never serves an old cached run. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}
const VERSION_ID = hash([REQUIREMENTS_SYSTEM, VERDICTS_SYSTEM, NOTE_SYSTEM, JSON.stringify(TEXTS)].join('|'));

/** One visitor = one IPv4 address, or one /64 for IPv6. */
function visitor(req: Request): string {
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}

function modelSettings(env: Env) {
  const model = env.MODEL || DEFAULT_MODEL;
  const reasoning = env.MODEL ? env.MODEL_REASONING || undefined : DEFAULT_REASONING;
  const fallback = env.FALLBACK_MODEL ?? FALLBACK_MODEL;
  return { model, reasoning, fallback: fallback && fallback !== model ? fallback : undefined };
}

// ---------- the Guard (one instance, named "global") ----------

interface DayCount { date: string; total: number; ips: Record<string, number> }

export class Guard {
  private hits = new Map<string, number[]>(); // visitor -> request times in the last minute
  private runs = new Map<string, number[]>(); // visitor -> new-run times in the last minute
  private day?: DayCount;
  private state: DOState;

  constructor(state: DOState) {
    this.state = state;
  }

  async fetch(req: Request): Promise<Response> {
    const body = (await req.json()) as { op: 'check' | 'store'; ip?: string; key: string; value?: ScreeningRun };
    if (body.op === 'store') {
      await this.state.storage.put(`run:${body.key}`, body.value);
      return json({ ok: true });
    }
    return json(await this.check(body.ip ?? 'local', body.key));
  }

  private async check(ip: string, key: string): Promise<Verdict> {
    const now = Date.now();
    const lastMinute = (m: Map<string, number[]>) => {
      const times = (m.get(ip) ?? []).filter((t) => now - t < 60_000);
      m.set(ip, times);
      return times;
    };
    if (this.hits.size > 20_000) this.hits.clear();
    if (this.runs.size > 20_000) this.runs.clear();

    const hits = lastMinute(this.hits);
    if (hits.length >= LIMITS.perMinute) return { deny: 'That was a lot of requests in one minute. Wait a moment and try again.' };
    hits.push(now);

    const cached = await this.state.storage.get<ScreeningRun>(`run:${key}`);
    if (cached) return { cached };

    const runs = lastMinute(this.runs);
    if (runs.length >= LIMITS.runsPerMinute) return { deny: 'That was a lot of live runs in one minute. Wait a moment and try again.' };

    const today = new Date(now).toISOString().slice(0, 10);
    if (this.day?.date !== today) {
      const stored = await this.state.storage.get<DayCount>('day');
      this.day = stored?.date === today ? stored : { date: today, total: 0, ips: {} };
    }
    const day = this.day;
    if ((day.ips[ip] ?? 0) >= LIMITS.runsPerDay) return { deny: `You have started ${LIMITS.runsPerDay} live runs today, the daily limit. Mock mode still works.` };
    if (day.total >= LIMITS.runsTotalPerDay) return { deny: 'The demo has used its live budget for today. Mock mode still works.' };

    runs.push(now);
    day.total += 1;
    day.ips[ip] = (day.ips[ip] ?? 0) + 1;
    await this.state.storage.put('day', day);
    return { ok: true };
  }
}

// ---------- the Worker ----------

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== '/api/status' && url.pathname !== '/api/screen') {
      return Response.redirect(new URL(url.pathname.slice(1) + url.search, PAGE).href, 301);
    }

    // Only the demo page may call the API from a browser: same origin (local dev) or the allowed sites.
    const origin = req.headers.get('origin');
    const crossSite = origin !== null && origin !== url.origin;
    if (crossSite && !ALLOWED_ORIGINS.includes(origin)) return json({ error: 'Use the demo page.' }, 403);

    const res =
      req.method === 'OPTIONS'
        ? new Response(null, { status: 204 }) // the browser's CORS preflight for the JSON POST
        : url.pathname === '/api/status'
          ? status(env)
          : await screen(req, env, ctx);
    if (crossSite) {
      res.headers.set('access-control-allow-origin', origin);
      res.headers.set('access-control-allow-methods', 'GET, POST');
      res.headers.set('access-control-allow-headers', 'content-type');
      res.headers.set('access-control-max-age', '86400');
      res.headers.set('vary', 'origin');
    }
    return res;
  },
};

/** GET /api/status: whether live mode is on, and with which model. */
function status(env: Env): Response {
  const s = modelSettings(env);
  return json({
    live: Boolean(env.OPENROUTER_API_KEY),
    model: s.reasoning ? `${s.model} (reasoning ${s.reasoning})` : s.model,
    fallback: s.fallback ?? null,
    langfuse: Boolean(env.LANGFUSE_PUBLIC_KEY && env.LANGFUSE_SECRET_KEY),
  });
}

/** POST /api/screen: the Guard first (limits + cache), then the live pipeline, streamed. */
async function screen(req: Request, env: Env, ctx: Ctx): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  let jobId = '';
  try {
    jobId = String(((await req.json()) as { jobId?: unknown }).jobId ?? '');
  } catch {
    return json({ error: 'Send JSON: { "jobId": "..." }' }, 400);
  }
  const job = jobById(jobId);
  if (!job) return json({ error: 'Unknown job ad.' }, 400);
  if (!env.OPENROUTER_API_KEY) return json({ error: 'Live mode needs OPENROUTER_API_KEY in .dev.vars. Mock mode works without it.' }, 503);

  const s = modelSettings(env);
  const label = s.reasoning ? `${s.model} (reasoning ${s.reasoning})` : s.model;
  const key = `${VERSION_ID}|${label}|${job.id}`;
  const guard = env.GUARD.get(env.GUARD.idFromName('global'));
  const ask = (body: object) => guard.fetch('https://guard/', { method: 'POST', body: JSON.stringify(body) });

  const verdict = (await (await ask({ op: 'check', ip: visitor(req), key })).json()) as Verdict;
  if ('deny' in verdict) return json({ error: verdict.deny }, 429);

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  const send = (e: RunEvent) => writer.write(enc.encode(`${JSON.stringify(e)}\n`)).catch(() => undefined);
  const headers = { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' };

  if ('cached' in verdict) {
    ctx.waitUntil(send({ type: 'done', run: verdict.cached, cached: true }).then(() => writer.close()));
    return new Response(readable, { headers });
  }

  const tracer = createTracer(env);
  const llm = openRouter({ apiKey: env.OPENROUTER_API_KEY, model: s.model, reasoning: s.reasoning, fallback: s.fallback, timeoutMs: 45_000 });
  ctx.waitUntil(
    (async () => {
      try {
        const run = await runScreening(job, ALL_CVS, {
          llm,
          mode: 'live',
          model: label,
          concurrency: 4,
          tracer,
          tags: ['worker'],
          onEvent: (e) => {
            if (e.type !== 'done') void send(e);
          },
        });
        await send({ type: 'done', run });
        const clean = [...run.candidates, ...run.twins].every((c) => !c.error);
        if (clean) await ask({ op: 'store', key, value: run });
        console.log(JSON.stringify({ job: job.id, model: label, ms: run.ms, cost: run.cost, removed: run.totals.removed, cached: false }));
      } catch (err) {
        console.error(String(err));
        await send({ type: 'error', message: `The live run failed: ${String(err).slice(0, 200)}` });
      } finally {
        await writer.close().catch(() => undefined);
        await tracer?.flush();
      }
    })(),
  );
  return new Response(readable, { headers });
}
