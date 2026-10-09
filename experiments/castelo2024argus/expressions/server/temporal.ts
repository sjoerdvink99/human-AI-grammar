// Process 4 tool steps.
//   session -> [tool translate] -> video + model_timeline
//   video + model_timeline + timestamp -> [tool select] -> frame + predictions
//   frame + predictions + confidence_threshold -> [tool select] -> visible_predictions
import type { PerceptionEntry, Session, TimelineTrack } from "../shared/types.ts";

export function videoManifest(s: Session) {
  return {
    fps: s.fps,
    duration: s.duration,
    frames: s.frames.map((f) => ({ i: f.i, t: f.t, url: `/api/sessions/${s.id}/frames/${f.i}.png`, gaze: f.gaze.pixel })),
  };
}

export function buildTimeline(s: Session): TimelineTrack[] {
  const entries = [...s.perception].sort((a, b) => a.t - b.t);
  const tracks = new Map<string, TimelineTrack>();
  const push = (group: TimelineTrack["group"], label: string, start: number, end: number, confidence: number) => {
    const key = `${group}:${label}`;
    if (!tracks.has(key)) tracks.set(key, { group, label, segments: [] });
    const segs = tracks.get(key)!.segments;
    const last = segs[segs.length - 1];
    if (last && Math.abs(last.end - start) < 1e-6 && Math.abs(last.confidence - confidence) < 0.05) last.end = end;
    else segs.push({ start, end, confidence });
  };
  entries.forEach((e, i) => {
    const end = i + 1 < entries.length ? entries[i + 1].t : s.duration;
    if (end <= e.t) return;
    const best = (items: { label: string; confidence: number }[]) => {
      const m = new Map<string, number>();
      for (const it of items) m.set(it.label, Math.max(m.get(it.label) ?? 0, it.confidence));
      return m;
    };
    for (const [label, c] of best(e.objects)) push("object", label, e.t, end, c);
    for (const [label, c] of best(e.actions)) push("action", label, e.t, end, c);
    if (e.taskState) {
      const st = e.taskState;
      const label = st.currentStep > 0 ? `${st.currentStep}. ${st.stepText}` : "not started";
      push("step", label, e.t, end, st.confidence);
    }
  });
  const order = { step: 0, action: 1, object: 2 };
  return [...tracks.values()].sort((a, b) => order[a.group] - order[b.group] || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/** frame nearest to t, and the perception entry in effect at t (latest analysed frame <= t). */
export function selectAtTimestamp(s: Session, t: number): { frameIndex: number; t: number; predictions: PerceptionEntry | null } {
  let frameIndex = 0;
  let bestD = Infinity;
  for (const f of s.frames) {
    const d = Math.abs(f.t - t);
    if (d < bestD) { bestD = d; frameIndex = f.i; }
  }
  const ft = s.frames[frameIndex]?.t ?? t;
  let predictions: PerceptionEntry | null = null;
  for (const e of s.perception) if (e.t <= ft + 1e-6 && (!predictions || e.t > predictions.t)) predictions = e;
  return { frameIndex, t: ft, predictions };
}

export { filterPredictions } from "../shared/tools.ts";
