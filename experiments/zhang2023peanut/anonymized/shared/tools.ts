// Deterministic tool steps of the design. Pure functions, shared by server and client, unit-tested.
import type {
  Annotation, AudioClip, Box, ConsistencyIssue, ConsistencyReport, ExpandedAnnotation, Frame,
  Interval, Proposal, ScorerWeights, Segment, Verdict,
} from './types';

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 10);
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function clampBox(b: Box): Box {
  const x = clamp01(b.x), y = clamp01(b.y);
  return { x, y, w: Math.max(0.005, Math.min(1 - x, b.w)), h: Math.max(0.005, Math.min(1 - y, b.h)) };
}

export function iou(a: Box, b: Box): number {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

export function lerpBox(a: Box, b: Box, t: number): Box {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t };
}

// ---------- process 1: [tool select] r2* + r3* -> r4 + r5 ----------
/** Next keyframe after `current`: the first un-annotated frame that starts a new shot, or that lies
 *  `every` frames after the last annotated frame. Wraps around once. */
export function selectNextKeyframe(frames: Frame[], annotations: Annotation[], current: number, every = 5, shotThreshold = 0.12): number | null {
  const annotated = new Set(annotations.map((a) => a.frameIndex));
  const n = frames.length;
  let sinceAnnotated = 0;
  for (let step = 1; step <= n; step++) {
    const i = (current + step) % n;
    if (i === 0) sinceAnnotated = 0;
    const f = frames[i];
    if (annotated.has(f.index)) { sinceAnnotated = 0; continue; }
    sinceAnnotated++;
    const shot = i > 0 && frameDistance(frames[i - 1], f) >= shotThreshold;
    if (shot || i === 0 || sinceAnnotated >= every) return f.index;
  }
  return null;
}

// ---------- process 1: [tool select] r6*,r8*,r9* -> r10* ----------
export function filterByThreshold(proposals: Proposal[], threshold: number): Proposal[] {
  return proposals
    .filter((p) => (p.score ?? 0) >= threshold)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

// ---------- model_3 calibration (inference part of r26) ----------
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const logit = (p: number) => { const q = Math.min(0.999, Math.max(0.001, p)); return Math.log(q / (1 - q)); };

export function calibrate(raw: number, label: string | undefined, w: ScorerWeights): number {
  const pl = label ? w.perLabel[label] : undefined;
  const { a, b } = pl && pl.n >= 3 ? pl : w.global;
  return sigmoid(a * logit(raw) + b);
}

// ---------- process 7: [model_3 train] r14* + r2* + r3* -> r26 ----------
export interface TrainingExample { raw: number; label: string; y: 0 | 1 }

/** Proposals on frames that have human annotations become examples: positive when a human annotation
 *  with the same label overlaps it (IoU ≥ 0.5), negative otherwise. */
export function buildTrainingExamples(proposals: Record<number, Proposal[]>, annotations: Annotation[]): TrainingExample[] {
  const byFrame = new Map<number, Annotation[]>();
  for (const a of annotations) byFrame.set(a.frameIndex, [...(byFrame.get(a.frameIndex) ?? []), a]);
  const out: TrainingExample[] = [];
  for (const [fi, anns] of byFrame) {
    for (const p of proposals[fi] ?? []) {
      if (p.rawScore == null || !p.label) continue;
      const hit = anns.some((a) => a.label === p.label && iou(a.box, p.box) >= 0.5);
      out.push({ raw: p.rawScore, label: p.label, y: hit ? 1 : 0 });
    }
  }
  return out;
}

function fitLogistic(ex: TrainingExample[], prior = { a: 1, b: 0 }, l2 = 0.5, iters = 400, lr = 0.1) {
  let { a, b } = prior;
  for (let i = 0; i < iters; i++) {
    let ga = 0, gb = 0;
    for (const e of ex) {
      const x = logit(e.raw);
      const err = sigmoid(a * x + b) - e.y;
      ga += err * x; gb += err;
    }
    ga = ga / Math.max(1, ex.length) + l2 * (a - prior.a) / Math.max(1, ex.length);
    gb = gb / Math.max(1, ex.length) + l2 * (b - prior.b) / Math.max(1, ex.length);
    a -= lr * ga; b -= lr * gb;
  }
  return { a, b };
}

export function trainScorer(examples: TrainingExample[]): ScorerWeights {
  const global = examples.length ? fitLogistic(examples) : { a: 1, b: 0 };
  const perLabel: ScorerWeights['perLabel'] = {};
  const labels = [...new Set(examples.map((e) => e.label))];
  for (const l of labels) {
    const ex = examples.filter((e) => e.label === l);
    perLabel[l] = { ...fitLogistic(ex, global), n: ex.length };
  }
  const w: ScorerWeights = { global, perLabel, examples: examples.length, trainedAt: new Date().toISOString() };
  if (examples.length) {
    const correct = examples.filter((e) => (calibrate(e.raw, e.label, w) >= 0.5 ? 1 : 0) === e.y).length;
    w.accuracy = correct / examples.length;
  }
  return w;
}

// ---------- process 3: [tool expand] r14* + r2* -> r17* ----------
export function groupTracks(annotations: Annotation[]): Map<string, Annotation[]> {
  const m = new Map<string, Annotation[]>();
  for (const a of annotations) m.set(a.trackId, [...(m.get(a.trackId) ?? []), a]);
  for (const list of m.values()) list.sort((x, y) => x.time - y.time);
  return m;
}

export function expandTracks(annotations: Annotation[], frames: Frame[], maxGap: number): ExpandedAnnotation[] {
  const out: ExpandedAnnotation[] = [];
  for (const [trackId, keys] of groupTracks(annotations)) {
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      out.push({ trackId, label: k.label, frameIndex: k.frameIndex, time: k.time, box: k.box, interpolated: false });
      const n = keys[i + 1];
      if (!n || n.time - k.time > maxGap) continue;
      for (const f of frames) {
        if (f.time <= k.time || f.time >= n.time) continue;
        const t = (f.time - k.time) / (n.time - k.time);
        out.push({ trackId, label: k.label, frameIndex: f.index, time: f.time, box: lerpBox(k.box, n.box, t), interpolated: true });
      }
    }
  }
  return out.sort((a, b) => a.trackId.localeCompare(b.trackId) || a.time - b.time);
}

// ---------- process 3: [tool evaluate] r17* -> r18 ----------
export function checkConsistency(annotations: Annotation[], maxGap: number, minIou = 0.05): ConsistencyReport {
  const issues: ConsistencyIssue[] = [];
  for (const [trackId, keys] of groupTracks(annotations)) {
    for (let i = 0; i + 1 < keys.length; i++) {
      const k = keys[i], n = keys[i + 1];
      if (k.label !== n.label)
        issues.push({ trackId, kind: 'label-conflict', severity: 'conflict', from: k.time, to: n.time,
          message: `Track changes label from “${k.label}” to “${n.label}”` });
      if (n.time - k.time > maxGap)
        issues.push({ trackId, kind: 'gap', severity: 'warning', from: k.time, to: n.time,
          message: `Gap of ${(n.time - k.time).toFixed(1)}s between keyframes is not interpolated` });
      else if (iou(k.box, n.box) < minIou && Math.hypot(k.box.x - n.box.x, k.box.y - n.box.y) > 0.3)
        issues.push({ trackId, kind: 'jump', severity: 'warning', from: k.time, to: n.time,
          message: `Box jumps across the frame between ${k.time.toFixed(1)}s and ${n.time.toFixed(1)}s` });
    }
  }
  const verdict: Verdict = issues.some((i) => i.severity === 'conflict') ? 'conflict' : issues.length ? 'warning' : 'ok';
  return { verdict, issues };
}

// ---------- process 3: [tool select] r18 + r14* -> r19 ----------
/** Intervals between consecutive keyframes that are free of issues; isolated keyframes span one sample period. */
export function selectValidIntervals(annotations: Annotation[], report: ConsistencyReport, period: number): Interval[] {
  const out: Interval[] = [];
  const bad = (trackId: string, from: number, to: number) =>
    report.issues.some((i) => i.trackId === trackId && i.from === from && i.to === to);
  for (const [trackId, keys] of groupTracks(annotations)) {
    let cur: Interval | null = null;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!cur) cur = { trackId, label: k.label, start: k.time, end: k.time + period };
      const n = keys[i + 1];
      if (n && !bad(trackId, k.time, n.time) && n.label === cur.label) {
        cur.end = n.time + period;
      } else {
        out.push(cur);
        cur = null;
      }
    }
  }
  return out;
}

// ---------- process 3: [tool expand] r19 + r14* -> r20* ----------
export function intervalsToSegments(intervals: Interval[], annotations: Annotation[], duration: number): Segment[] {
  return intervals.map((iv) => ({
    id: uid('seg_'),
    trackId: iv.trackId,
    label: iv.label,
    start: Math.max(0, iv.start),
    end: Math.min(duration, iv.end),
    keyframes: annotations
      .filter((a) => a.trackId === iv.trackId && a.time >= iv.start && a.time <= iv.end)
      .sort((a, b) => a.time - b.time)
      .map((a) => ({ time: a.time, box: a.box })),
    source: 'tracks' as const,
  }));
}

// ---------- process 4: [tool expand] r13 + r2* + r3* -> r21 ----------
export function frameDistance(a: Frame, b: Frame): number {
  const n = Math.min(a.signature.length, b.signature.length);
  if (!n) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.abs(a.signature[i] - b.signature[i]);
  return s / n / 255;
}

export interface PropagateOptions { shotThreshold: number; stopAtSilence: boolean; maxSeconds: number }

/** Extend an annotation forwards and backwards until a shot change (frame signature distance) or,
 *  optionally, until the audio goes silent. */
export function propagateAnnotation(a: Annotation, frames: Frame[], clips: AudioClip[], period: number,
  opt: PropagateOptions): Segment {
  const idx = frames.findIndex((f) => f.index === a.frameIndex);
  const silent = (i: number) => opt.stopAtSilence && clips[i] && !clips[i].features.speechLikely;
  let lo = idx, hi = idx;
  while (lo > 0 && frameDistance(frames[lo - 1], frames[lo]) < opt.shotThreshold && !silent(lo - 1)
    && a.time - frames[lo - 1].time <= opt.maxSeconds) lo--;
  while (hi < frames.length - 1 && frameDistance(frames[hi], frames[hi + 1]) < opt.shotThreshold && !silent(hi + 1)
    && frames[hi + 1].time - a.time <= opt.maxSeconds) hi++;
  return {
    id: uid('seg_'),
    trackId: a.trackId,
    label: a.label,
    start: frames[lo]?.time ?? a.time,
    end: (frames[hi]?.time ?? a.time) + period,
    keyframes: [{ time: a.time, box: a.box }],
    source: 'propagated',
  };
}

// ---------- processes 5/6: helpers for r20 edits ----------
export function boxAt(seg: Segment, t: number): Box | null {
  if (t < seg.start || t >= seg.end || !seg.keyframes.length) return null;
  const k = seg.keyframes;
  if (t <= k[0].time) return k[0].box;
  if (t >= k[k.length - 1].time) return k[k.length - 1].box;
  for (let i = 0; i + 1 < k.length; i++)
    if (t >= k[i].time && t <= k[i + 1].time)
      return lerpBox(k[i].box, k[i + 1].box, (t - k[i].time) / (k[i + 1].time - k[i].time || 1));
  return null;
}

export function splitSegment(seg: Segment, t: number): [Segment, Segment] | null {
  if (t <= seg.start || t >= seg.end) return null;
  const left: Segment = { ...seg, end: t, keyframes: seg.keyframes.filter((k) => k.time < t), source: 'edited' };
  const right: Segment = { ...seg, id: uid('seg_'), start: t, keyframes: seg.keyframes.filter((k) => k.time >= t), source: 'edited' };
  const b = boxAt(seg, t);
  if (b) { if (!left.keyframes.length) left.keyframes = [{ time: seg.start, box: b }]; if (!right.keyframes.length || right.keyframes[0].time > t) right.keyframes = [{ time: t, box: b }, ...right.keyframes]; }
  return [left, right];
}

export function validateSegment(seg: Segment, duration: number, labels: string[]): string | null {
  if (!(seg.end > seg.start)) return 'Segment end must be after start';
  if (seg.start < 0 || seg.end > duration + 1e-6) return 'Segment must lie within the video';
  if (!labels.includes(seg.label)) return `Label “${seg.label}” is not in the label schema`;
  return null;
}
