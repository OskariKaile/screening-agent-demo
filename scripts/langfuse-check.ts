// Checks that traces and scores arrived in Langfuse, through its public API (no browser).
// Reads the keys from .dev.vars (or the environment) and prints counts only, never the keys.
//
//   node scripts/langfuse-check.ts                    everything from the last 24 hours
//   node scripts/langfuse-check.ts 2026-12-06T13:00Z  everything since that time
//
// Langfuse Cloud removed GET /api/public/traces and the v1/v2 score lists on 2026-11-16, so this
// reads GET /api/public/v2/observations (grouped by traceId) and GET /api/public/v3/scores.
// Langfuse says data sent through /api/public/ingestion can take several minutes to show up there.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LANGFUSE_URL } from '../src/core/langfuse.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const vars: Record<string, string> = {};
if (existsSync(`${ROOT}.dev.vars`)) {
  for (const line of readFileSync(`${ROOT}.dev.vars`, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) vars[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const env = (k: string) => process.env[k] || vars[k];
const pk = env('LANGFUSE_PUBLIC_KEY');
const sk = env('LANGFUSE_SECRET_KEY');
if (!pk || !sk) {
  console.error('LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY missing in .dev.vars');
  process.exit(1);
}
const base = (env('LANGFUSE_BASE_URL') || env('LANGFUSE_BASEURL') || env('LANGFUSE_HOST') || DEFAULT_LANGFUSE_URL).replace(/\/+$/, '');
const since = process.argv[2] ? new Date(process.argv[2]) : new Date(Date.now() - 24 * 3600_000);
const auth = `Basic ${btoa(`${pk}:${sk}`)}`;

async function get(path: string): Promise<any> {
  const res = await fetch(`${base}${path}`, { headers: { authorization: auth } });
  if (!res.ok) throw new Error(`${path.split('?')[0]}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** Follow either cursor or page pagination, whichever the endpoint uses. */
async function all(path: string, max = 5000): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  let paged = false; // page numbers only once the endpoint shows it uses them (v3 scores rejects "page")
  for (let page = 1; page <= 100 && out.length < max; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const next = cursor ? `&cursor=${encodeURIComponent(cursor)}` : paged ? `&page=${page}` : '';
    const body = await get(`${path}${sep}limit=100${next}`);
    const data: any[] = body.data ?? [];
    out.push(...data);
    cursor = body.meta?.cursor ?? body.meta?.nextCursor ?? undefined;
    paged = !cursor && Boolean(body.meta?.totalPages);
    const more = cursor ? true : paged ? page < body.meta.totalPages : false;
    if (!data.length || !more) break;
  }
  return out;
}

const count = (xs: string[]) => Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {}));
const at = encodeURIComponent(since.toISOString());

console.log(`Langfuse ${new URL(base).host}, since ${since.toISOString()}`);
const obs = await all(`/api/public/v2/observations?fields=core,basic,usage&fromStartTime=${at}`);
const traceIds = new Set(obs.map((o) => o.traceId));
console.log(`observations: ${obs.length} in ${traceIds.size} traces`);
for (const [k, n] of count(obs.map((o) => `${o.type ?? '?'} ${String(o.name ?? '?').replace(/ \(attempt \d\)/, '')}`))) console.log(`  ${k}: ${n}`);
const cost = obs.reduce((s, o) => s + Number(o.totalCost ?? o.calculatedTotalCost ?? o.costDetails?.total ?? 0), 0);
if (cost) console.log(`  cost recorded on generations: $${cost.toFixed(4)}`);

let scores: any[] = [];
try {
  scores = await all(`/api/public/v3/scores?fromTimestamp=${at}`);
} catch {
  scores = (await all('/api/public/v3/scores')).filter((s) => !s.timestamp || new Date(s.timestamp) >= since);
}
console.log(`scores: ${scores.length}`);
for (const [name, n] of count(scores.map((s) => s.name))) console.log(`  ${name}: ${n}`);
