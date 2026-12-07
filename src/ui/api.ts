// How the page gets a screening run:
//   mock: runs the shared pipeline right here in the browser with the hand-written answers;
//   live: asks the Worker (worker/index.ts), which holds the key and streams NDJSON events. Locally
//   it is the same origin; on GitHub Pages it is the deployed Worker (see vite.config.ts).

import { MOCK_MODEL, mockLlm } from '../core/mock.ts';
import { runScreening } from '../core/pipeline.ts';
import type { RunEvent, ScreeningRun } from '../core/types.ts';
import { ALL_CVS, jobById } from '../data/dataset.ts';

export interface ApiStatus {
  /** false when the page runs without the Worker (npm run dev:ui, or a static host) */
  reachable: boolean;
  live: boolean;
  model?: string;
  fallback?: string | null;
  langfuse?: boolean;
}

export async function getStatus(): Promise<ApiStatus> {
  try {
    const res = await fetch(`${__API_ORIGIN__}/api/status`, { headers: { accept: 'application/json' } });
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return { reachable: false, live: false };
    return { reachable: true, ...((await res.json()) as Omit<ApiStatus, 'reachable'>) };
  } catch {
    return { reachable: false, live: false };
  }
}

export function runMock(jobId: string, onEvent: (e: RunEvent) => void): Promise<ScreeningRun> {
  const job = jobById(jobId)!;
  // a short delay per call so the progress is visible; the answers themselves are instant
  return runScreening(job, ALL_CVS, { llm: mockLlm({ delayMs: 40 }), mode: 'mock', model: MOCK_MODEL, onEvent, concurrency: 4 });
}

export async function runLive(jobId: string, onEvent: (e: RunEvent) => void): Promise<ScreeningRun> {
  const res = await fetch(`${__API_ORIGIN__}/api/screen`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jobId }),
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `The API answered ${res.status}.`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as RunEvent;
      onEvent(event);
      if (event.type === 'error') throw new Error(event.message);
      if (event.type === 'done') return event.run;
    }
    if (done) break;
  }
  throw new Error('The live run ended without a result.');
}
