import type { ErrorInterval, Note, Region } from '../types';
import { notesIn } from './match';

/** P4 tool_1 select: selected_region_1 + reference_notes_1 → target_notes_1 (times relative to the region start). */
export function selectTargetNotes(region: Region, notes: Note[]): Note[] {
  return notesIn(notes, region).map((n) => ({
    start: Math.max(0, n.start - region.start),
    end: Math.min(region.end, n.end) - region.start,
    midi: n.midi,
  }));
}

export const TOLERANCE_CENTS = 50;
const STEP = 0.02;

/** Signed deviation in cents, folded into ±600 so singing an octave lower/higher counts as in tune. */
export function foldedCents(performed: number, target: number) {
  let c = (performed - target) * 100;
  c = ((((c + 600) % 1200) + 1200) % 1200) - 600;
  return c;
}

function scoreAt(target: Note[], performed: Note[], offset: number) {
  let total = 0;
  let good = 0;
  const samples: { t: number; kind: ErrorInterval['kind'] | 'ok'; cents: number }[] = [];
  for (const n of target) {
    for (let t = n.start + STEP / 2; t < n.end; t += STEP) {
      total++;
      const p = performed.find((q) => q.start <= t + offset && q.end > t + offset);
      if (!p) { samples.push({ t, kind: 'missed', cents: 0 }); continue; }
      const cents = foldedCents(p.midi, n.midi);
      if (Math.abs(cents) <= TOLERANCE_CENTS) { good++; samples.push({ t, kind: 'ok', cents }); }
      else samples.push({ t, kind: cents > 0 ? 'sharp' : 'flat', cents });
    }
  }
  return { score: total ? (100 * good) / total : 0, samples };
}

/**
 * P4 tool_1 evaluate: target_notes_1 + performed_notes_1 → score_1 + error_intervals_1.
 * Searches a ±0.3 s alignment offset (input latency / early-late entry), then scores the share of
 * target-note time sung within ±50 cents (octave-folded).
 */
export function evaluatePerformance(target: Note[], performed: Note[]) {
  let best = { score: -1, offset: 0, samples: [] as ReturnType<typeof scoreAt>['samples'] };
  for (let off = -0.3; off <= 0.3001; off += 0.02) {
    const r = scoreAt(target, performed, off);
    if (r.score > best.score) best = { ...r, offset: off };
  }
  const errors: ErrorInterval[] = [];
  type Run = ErrorInterval & { n: number };
  const box: { cur: Run | null } = { cur: null };
  const push = () => {
    const c = box.cur;
    if (c && c.end - c.start >= 0.1) errors.push({ start: c.start, end: c.end, kind: c.kind, cents: Math.round(c.cents / c.n) });
    box.cur = null;
  };
  for (const s of best.samples) {
    const c = box.cur;
    if (s.kind === 'ok') { push(); continue; }
    if (c && c.kind === s.kind && s.t - c.end < STEP * 1.5) {
      c.end = s.t + STEP / 2; c.cents += s.cents; c.n++;
    } else {
      push();
      box.cur = { start: s.t - STEP / 2, end: s.t + STEP / 2, kind: s.kind, cents: s.cents, n: 1 };
    }
  }
  push();
  // extra singing outside any target note
  for (const p of performed) {
    const ps = p.start - best.offset, pe = p.end - best.offset;
    const overlaps = target.some((n) => n.start - 0.1 < pe && n.end + 0.1 > ps);
    if (!overlaps && pe - ps >= 0.2) errors.push({ start: ps, end: pe, kind: 'extra', cents: 0 });
  }
  errors.sort((a, b) => a.start - b.start);
  return { score: Math.round(best.score), errors, offset: best.offset };
}
