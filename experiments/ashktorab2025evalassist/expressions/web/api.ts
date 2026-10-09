import type { RunEvent } from '../shared/types.ts';

/** POST a run and consume the NDJSON event stream; resolves with the final `results` value. */
export async function streamRun<T>(url: string, body: unknown, onEvent: (e: RunEvent) => void): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error ?? `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let final: T | undefined;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const e = JSON.parse(line) as RunEvent;
      if (e.type === 'error') throw new Error(e.message);
      if (e.type === 'results') final = e.value as T;
      else onEvent(e);
    }
  }
  if (final === undefined) throw new Error('Run ended without results.');
  return final;
}
