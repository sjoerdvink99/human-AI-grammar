// tool_2 compose (process 4): feedback_1 = melody overlay + error highlights for one attempt.
import type { Attempt, Note } from "./api";
import { drawRoll } from "./roll";

const pitchOk = (a: number, b: number) => a === b || Math.abs(a - b) === 12;
const overlaps = (a: Note, b: Note) => Math.min(a.end, b.end) > Math.max(a.start, b.start);

export function renderFeedback(canvas: HTMLCanvasElement, a: Attempt, length: number, cursor: number | null = null): void {
  const correct = (p: Note) => a.target_notes.some((t) => overlaps(t, p) && pitchOk(t.midi, p.midi));
  const end = Math.max(length, ...a.performed_notes.map((n) => n.end), 0.5);
  drawRoll(canvas, {
    t0: 0, t1: end, axis: true, cursor,
    bands: a.error_intervals.map((e) => ({
      start: e.start, end: e.end, color: "rgba(229,83,75,0.16)",
      text: e.kind === "missed" ? "missed" : e.kind === "wrong" ? `played ${e.played}` : "extra",
    })),
    layers: [
      { notes: a.target_notes, color: "rgba(107,114,128,0.45)", height: 1, label: true },
      { notes: a.performed_notes, color: (n) => (correct(n) ? "#2f9e5b" : "#e5534b"), height: 0.45 },
    ],
  });
}

export function describeErrors(a: Attempt): string {
  if (!a.error_intervals.length) return a.target_notes.length ? "No errors detected." : "";
  const c = { missed: 0, wrong: 0, extra: 0 };
  a.error_intervals.forEach((e) => c[e.kind]++);
  return [c.wrong && `${c.wrong} wrong note${c.wrong > 1 ? "s" : ""}`,
          c.missed && `${c.missed} missed`, c.extra && `${c.extra} extra`].filter(Boolean).join(" · ");
}
