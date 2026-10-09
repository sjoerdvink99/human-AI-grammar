import type { PositionRow } from './types.ts';

/** Parse the r6 position log: CSV with columns time, participant, x, y (aliases accepted). */
export function parsePositionsCsv(text: string): PositionRow[] {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
  const ti = col('time', 't', 'timestamp', 'seconds');
  const pi = col('participant', 'id', 'name', 'person', 'tag');
  const xi = col('x');
  const yi = col('y');
  if ([ti, pi, xi, yi].some((i) => i < 0)) throw new Error('Positions CSV needs columns time, participant, x, y');
  return lines
    .slice(1)
    .map((l) => l.split(','))
    .map((c) => ({ time: Number(c[ti]), participant: c[pi]?.trim(), x: Number(c[xi]), y: Number(c[yi]) }))
    .filter((r) => r.participant && [r.time, r.x, r.y].every(Number.isFinite))
    .sort((a, b) => a.time - b.time);
}
