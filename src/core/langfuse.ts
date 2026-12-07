// Optional Langfuse tracing, without the SDK.
//
// Traces and their steps go to Langfuse's OpenTelemetry endpoint as OTLP/HTTP JSON
// (POST /api/public/otel/v1/traces): one root span per trace, one child span per step, and
// one "generation" span per model call, with Langfuse's own span attributes (langfuse.trace.*,
// langfuse.observation.*). Scores go to the ingestion API (POST /api/public/ingestion,
// "score-create"), which still accepts them. Langfuse Cloud switched off the older
// trace-create / span-create ingestion events in November 2026, so those are not used.
//
// If LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are not set, createTracer() returns undefined
// and nothing is sent. Sending never throws: a tracing problem must not break a screening.

import type { CallRecord } from './types.ts';

export interface LangfuseEnv {
  LANGFUSE_PUBLIC_KEY?: string;
  LANGFUSE_SECRET_KEY?: string;
  LANGFUSE_BASEURL?: string;
  LANGFUSE_BASE_URL?: string;
  LANGFUSE_HOST?: string;
}

export const DEFAULT_LANGFUSE_URL = 'https://cloud.langfuse.com'; // EU region
const MAX_REQUEST_BYTES = 1_000_000;
const SERVICE = 'screening-agent-demo';

export interface SpanInput {
  name: string;
  startTime: number;
  endTime: number;
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
}

// ---------- OTLP JSON pieces ----------

type AnyValue = { stringValue: string } | { intValue: string } | { doubleValue: number } | { boolValue: boolean } | { arrayValue: { values: AnyValue[] } };
interface KeyValue { key: string; value: AnyValue }
export interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: KeyValue[];
  status?: { code: number; message?: string };
}

interface ScoreEvent {
  id: string;
  timestamp: string;
  type: 'score-create';
  body: Record<string, unknown>;
}

const hex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const nanos = (ms: number) => `${Math.round(ms)}000000`;
const json = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

function value(v: unknown): AnyValue {
  if (Array.isArray(v)) return { arrayValue: { values: v.map((x) => value(String(x))) } };
  if (typeof v === 'boolean') return { boolValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v };
  return { stringValue: json(v) };
}

/** Build span attributes, skipping undefined values; objects become JSON strings. */
function attrs(entries: Record<string, unknown>): KeyValue[] {
  return Object.entries(entries)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([key, v]) => ({ key, value: value(v) }));
}

const prefixed = (prefix: string, obj?: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(obj ?? {}).map(([k, v]) => [`${prefix}${k}`, v !== null && typeof v === 'object' ? JSON.stringify(v) : v]));

interface TraceInfo {
  rootSpanId: string;
  /** trace-wide attributes, copied onto every span so they can be filtered (Langfuse's advice) */
  shared: Record<string, unknown>;
}

export class Tracer {
  private spans: OtlpSpan[] = [];
  private scores: ScoreEvent[] = [];
  private traces = new Map<string, TraceInfo>();
  private baseUrl: string;
  private auth: string;
  private fetchFn: typeof fetch;

  // The default wraps the global fetch: stored as a method and called as this.fetchFn(), the
  // Workers runtime throws "Illegal invocation" (Node does not mind, so only the Worker broke).
  constructor(publicKey: string, secretKey: string, baseUrl = DEFAULT_LANGFUSE_URL, fetchFn: typeof fetch = (input, init) => fetch(input, init)) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.auth = `Basic ${btoa(`${publicKey}:${secretKey}`)}`;
    this.fetchFn = fetchFn;
  }

  /** One trace (its root span covers startTime to now); returns the trace id. */
  trace(t: { name: string; input?: unknown; output?: unknown; sessionId?: string; tags?: string[]; metadata?: Record<string, unknown>; startTime?: number; endTime?: number }): string {
    const traceId = hex(16);
    const rootSpanId = hex(8);
    const shared = { 'langfuse.trace.name': t.name, 'langfuse.session.id': t.sessionId, 'langfuse.trace.tags': t.tags };
    this.traces.set(traceId, { rootSpanId, shared });
    const end = t.endTime ?? Date.now();
    this.spans.push({
      traceId,
      spanId: rootSpanId,
      name: t.name,
      kind: 1,
      startTimeUnixNano: nanos(t.startTime ?? end),
      endTimeUnixNano: nanos(end),
      attributes: attrs({
        ...shared,
        'langfuse.observation.type': 'span',
        'langfuse.observation.input': t.input === undefined ? undefined : json(t.input),
        'langfuse.observation.output': t.output === undefined ? undefined : json(t.output),
        ...prefixed('langfuse.trace.metadata.', t.metadata),
      }),
    });
    return traceId;
  }

  private child(traceId: string, name: string, start: number, end: number, extra: Record<string, unknown>, status?: OtlpSpan['status']) {
    const info = this.traces.get(traceId);
    this.spans.push({
      traceId,
      spanId: hex(8),
      parentSpanId: info?.rootSpanId,
      name,
      kind: 1,
      startTimeUnixNano: nanos(start),
      endTimeUnixNano: nanos(end),
      attributes: attrs({ ...info?.shared, ...extra }),
      ...(status ? { status } : {}),
    });
  }

  span(traceId: string, s: SpanInput): void {
    this.child(traceId, s.name, s.startTime, s.endTime, {
      'langfuse.observation.type': 'span',
      'langfuse.observation.input': s.input === undefined ? undefined : json(s.input),
      'langfuse.observation.output': s.output === undefined ? undefined : json(s.output),
      ...prefixed('langfuse.observation.metadata.', s.metadata),
    });
  }

  generation(traceId: string, c: CallRecord): void {
    this.child(
      traceId,
      `${c.step} (attempt ${c.attempt})`,
      c.startedAt,
      c.endedAt,
      {
        'langfuse.observation.type': 'generation',
        'langfuse.observation.model.name': c.reply?.model,
        'langfuse.observation.input': json(c.messages),
        'langfuse.observation.output': c.reply?.text,
        'langfuse.observation.level': c.error ? 'WARNING' : 'DEFAULT',
        'langfuse.observation.status_message': c.error,
        'langfuse.observation.usage_details': c.reply ? JSON.stringify({ input: c.reply.inputTokens ?? 0, output: c.reply.outputTokens ?? 0 }) : undefined,
        'langfuse.observation.cost_details': c.reply ? JSON.stringify({ total: c.reply.cost }) : undefined,
      },
      c.error ? { code: 2, message: c.error } : undefined,
    );
  }

  score(traceId: string, name: string, value: number, comment?: string): void {
    this.scores.push({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      type: 'score-create',
      body: { id: crypto.randomUUID(), traceId, name, value, dataType: 'NUMERIC', comment },
    });
  }

  get pending(): number {
    return this.spans.length + this.scores.length;
  }

  /**
   * Send everything collected so far: spans first (OTLP), then scores (ingestion), in requests
   * of at most ~1 MB, since each generation carries a whole prompt. Never throws; returns false
   * if Langfuse refused anything.
   */
  async flush(): Promise<boolean> {
    const spans = this.spans.splice(0);
    const scores = this.scores.splice(0);
    let ok = true;
    for (const chunk of chunks(spans)) {
      const body = { resourceSpans: [{ resource: { attributes: attrs({ 'service.name': SERVICE }) }, scopeSpans: [{ scope: { name: SERVICE }, spans: chunk }] }] };
      ok = (await this.post('/api/public/otel/v1/traces', body, { 'x-langfuse-ingestion-version': '4' })) && ok;
    }
    for (const chunk of chunks(scores)) ok = (await this.post('/api/public/ingestion', { batch: chunk })) && ok;
    // every span of a trace is sent exactly once; forget the ids so memory stays flat
    if (spans.length) this.traces.clear();
    return ok;
  }

  private async post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<boolean> {
    try {
      const res = await this.fetchFn(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { authorization: this.auth, 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        console.error(`langfuse ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
        return false;
      }
      const reply = (await res.json().catch(() => ({}))) as { errors?: unknown[]; partialSuccess?: { rejectedSpans?: number | string; errorMessage?: string } };
      if (reply.errors?.length) {
        console.error(`langfuse ${path}: ${reply.errors.length} events rejected`, JSON.stringify(reply.errors[0]).slice(0, 300));
        return false;
      }
      if (Number(reply.partialSuccess?.rejectedSpans ?? 0) > 0) {
        console.error(`langfuse ${path}: ${reply.partialSuccess!.rejectedSpans} spans rejected: ${reply.partialSuccess!.errorMessage ?? ''}`);
        return false;
      }
      return true;
    } catch (err) {
      console.error(`langfuse ${path}: ${String(err).slice(0, 200)}`);
      return false;
    }
  }
}

/** Split into groups of at most ~1 MB of JSON each. */
function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  let size = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length;
    if (!out.length || size + n > MAX_REQUEST_BYTES) {
      out.push([]);
      size = 0;
    }
    out.at(-1)!.push(item);
    size += n;
  }
  return out;
}

/** A tracer if both keys are set, otherwise undefined (tracing silently off). */
export function createTracer(env: LangfuseEnv, fetchFn?: typeof fetch): Tracer | undefined {
  if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) return undefined;
  // LANGFUSE_BASE_URL is the name in Langfuse's own setup snippet, so it wins if both are set
  const base = env.LANGFUSE_BASE_URL || env.LANGFUSE_BASEURL || env.LANGFUSE_HOST || DEFAULT_LANGFUSE_URL;
  return new Tracer(env.LANGFUSE_PUBLIC_KEY, env.LANGFUSE_SECRET_KEY, base, fetchFn);
}
