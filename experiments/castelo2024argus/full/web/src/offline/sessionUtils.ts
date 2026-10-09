/** Deterministic [tool select] / [tool match] helpers over a loaded session_1. */
import type { InferenceResult, SensorSample, Session } from "../../../shared/types.ts";

export const frameUrl = (sessionId: string, frameId: string) => `/api/sessions/${sessionId}/frames/${frameId}`;

function nearestIndex(ts: number[], t: number): number {
  let lo = 0;
  let hi = ts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(ts[lo - 1] - t) <= Math.abs(ts[lo] - t)) return lo - 1;
  return lo;
}

/** frame_1: the recorded sample whose timestamp is closest to t */
export function frameAt(session: Session, t: number): SensorSample | null {
  if (!session.samples.length) return null;
  return session.samples[nearestIndex(session.samples.map((s) => s.t), t)];
}

/** predictions_1: the latest model cycle analysed at or before t (what the assistant believed at t) */
export function predictionsAt(session: Session, t: number): InferenceResult | null {
  let best: InferenceResult | null = null;
  for (const r of session.inferences) if (r.t <= t + 1 && (!best || r.t > best.t)) best = r;
  return best;
}

/** visible_predictions_1: detections whose confidence is at or above the threshold */
export function filterByConfidence(p: InferenceResult | null, threshold: number): InferenceResult | null {
  if (!p) return null;
  return {
    ...p,
    objects: p.objects.filter((o) => o.confidence >= threshold),
    actions: p.actions.filter((a) => a.confidence >= threshold),
  };
}
