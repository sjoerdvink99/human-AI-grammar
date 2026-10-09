import type { Note, PitchConstraints } from './types.ts';

/** All MIDI pitches allowed by the constraints, ascending. */
export function allowedPitches(c: PitchConstraints): number[] {
  const pcs = new Set(c.allowedPitchClasses);
  const out: number[] = [];
  for (let p = Math.max(0, c.minPitch); p <= Math.min(127, c.maxPitch); p++) {
    if (pcs.has(p % 12)) out.push(p);
  }
  return out;
}

/**
 * [tool modify] — moves every note that violates the pitch-range or pitch-class constraints
 * to the nearest allowed pitch (ties resolve downwards). Rhythm is untouched.
 * Returns the adjusted notes and how many notes were moved.
 */
export function applyConstraints(notes: Note[], c: PitchConstraints): { notes: Note[]; moved: number } {
  const allowed = allowedPitches(c);
  if (allowed.length === 0) return { notes: notes.map((n) => ({ ...n })), moved: 0 };
  const allowedSet = new Set(allowed);
  let moved = 0;
  const out = notes.map((n) => {
    if (allowedSet.has(n.pitch)) return { ...n };
    moved++;
    let best = allowed[0];
    for (const p of allowed) {
      if (Math.abs(p - n.pitch) < Math.abs(best - n.pitch)) best = p;
    }
    return { ...n, pitch: best };
  });
  return { notes: out, moved };
}

export const NO_CONSTRAINTS: PitchConstraints = {
  minPitch: 0,
  maxPitch: 127,
  allowedPitchClasses: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
