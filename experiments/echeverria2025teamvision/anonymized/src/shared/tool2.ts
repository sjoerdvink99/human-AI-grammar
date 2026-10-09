// tool_2 — the deterministic analytics/visualisation engine shared by P4, P5, P6, P7 (tail), P8–P11.
import {
  DIALOGUE_ACTS,
  type ActCountRow,
  type AudioFeatureRow,
  type CompareSelection,
  type DialogueAct,
  type LabelRecord,
  type MomentSelection,
  type MovementRow,
  type PositionRow,
  type ProximityEdge,
  type SessionState,
  type TimeSelection,
  type Utterance,
  type UtteranceLabel,
} from './types.ts';

export const MOVE_WINDOW = 2; // seconds per movement bin
export const PROXIMITY_M = 1.5; // metres counted as "close"

export interface Window {
  start: number;
  end: number;
}

const inWin = (t: number, w?: Window) => !w || (t >= w.start && t <= w.end);

export function participantsOf(s: Pick<SessionState, 'positions' | 'audio' | 'utterances'>): string[] {
  const set = new Set<string>();
  s.audio.forEach((a) => set.add(a.participant));
  s.positions.forEach((p) => set.add(p.participant));
  s.utterances.forEach((u) => set.add(u.participant));
  return [...set].sort();
}

export function sessionDuration(s: Pick<SessionState, 'positions' | 'audio' | 'utterances'>): number {
  let d = 0;
  s.audio.forEach((a) => (d = Math.max(d, a.duration)));
  s.positions.forEach((p) => (d = Math.max(d, p.time)));
  s.utterances.forEach((u) => (d = Math.max(d, u.end)));
  return d;
}

function byParticipant<T extends { participant: string }>(rows: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    if (!m.has(r.participant)) m.set(r.participant, []);
    m.get(r.participant)!.push(r);
  }
  return m;
}

/** Position of a participant at time t (linear interpolation over the sorted log). */
export function positionAt(rows: PositionRow[], t: number): { x: number; y: number } | null {
  if (!rows.length) return null;
  let lo = 0;
  let hi = rows.length - 1;
  if (t <= rows[0].time) return rows[0];
  if (t >= rows[hi].time) return rows[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].time <= t) lo = mid;
    else hi = mid;
  }
  const a = rows[lo];
  const b = rows[hi];
  const k = (t - a.time) / Math.max(1e-9, b.time - a.time);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

const speakingAt = (feat: Map<string, Map<number, boolean>>, p: string, t: number) => feat.get(p)?.get(Math.floor(t * 2) / 2) ?? false;

function featureIndex(features: AudioFeatureRow[]): Map<string, Map<number, boolean>> {
  const m = new Map<string, Map<number, boolean>>();
  for (const f of features) {
    if (!m.has(f.participant)) m.set(f.participant, new Map());
    m.get(f.participant)!.set(f.t, f.speaking);
  }
  return m;
}

// ---------- P4: (r6) -> [tool_2 extract] -> (r7) ----------
export function extractMovement(positions: PositionRow[], w?: Window): MovementRow[] {
  const out: MovementRow[] = [];
  for (const [p, rows] of byParticipant(positions.filter((r) => inWin(r.time, w)))) {
    const bins = new Map<number, number>();
    for (let i = 1; i < rows.length; i++) {
      const d = Math.hypot(rows[i].x - rows[i - 1].x, rows[i].y - rows[i - 1].y);
      const b = Math.floor(rows[i].time / MOVE_WINDOW) * MOVE_WINDOW;
      bins.set(b, (bins.get(b) ?? 0) + d);
    }
    for (const [t, dist] of [...bins].sort((a, b) => a[0] - b[0])) out.push({ t, participant: p, speed: +(dist / MOVE_WINDOW).toFixed(3) });
  }
  return out;
}

// ---------- P5: (r6) + (r5) + (r9) -> [tool_2 compose] -> (r10) ----------
export interface MapModel {
  trails: Record<string, { x: number; y: number }[]>;
  speech: { participant: string; x: number; y: number; t: number }[];
}
export function composeMap(positions: PositionRow[], features: AudioFeatureRow[], w?: Window): MapModel {
  const trails: MapModel['trails'] = {};
  const byP = byParticipant(positions);
  for (const [p, rows] of byP) trails[p] = rows.filter((r) => inWin(r.time, w)).map((r) => ({ x: r.x, y: r.y }));
  const speech: MapModel['speech'] = [];
  for (const f of features) {
    if (!f.speaking || !inWin(f.t, w)) continue;
    const pos = positionAt(byP.get(f.participant) ?? [], f.t);
    if (pos) speech.push({ participant: f.participant, x: pos.x, y: pos.y, t: f.t });
  }
  return { trails, speech };
}

// ---------- P6: (r6) + (r5) -> [tool_2 extract] -> (r11) ----------
export function extractProximity(positions: PositionRow[], features: AudioFeatureRow[], w?: Window): ProximityEdge[] {
  const feat = featureIndex(features);
  const byTime = new Map<number, PositionRow[]>();
  for (const r of positions) {
    if (!inWin(r.time, w)) continue;
    if (!byTime.has(r.time)) byTime.set(r.time, []);
    byTime.get(r.time)!.push(r);
  }
  const times = [...byTime.keys()].sort((a, b) => a - b);
  const edges = new Map<string, ProximityEdge>();
  for (let i = 0; i < times.length; i++) {
    const dt = i + 1 < times.length ? Math.min(times[i + 1] - times[i], 5) : 0;
    const rows = byTime.get(times[i])!;
    for (let a = 0; a < rows.length; a++)
      for (let b = a + 1; b < rows.length; b++) {
        const [pa, pb] = [rows[a], rows[b]].sort((x, y) => x.participant.localeCompare(y.participant));
        const key = `${pa.participant}|${pb.participant}`;
        if (!edges.has(key)) edges.set(key, { a: pa.participant, b: pb.participant, closeSeconds: 0, talkWhileCloseSeconds: 0 });
        if (Math.hypot(pa.x - pb.x, pa.y - pb.y) <= PROXIMITY_M) {
          const e = edges.get(key)!;
          e.closeSeconds += dt;
          if (speakingAt(feat, pa.participant, times[i]) || speakingAt(feat, pb.participant, times[i])) e.talkWhileCloseSeconds += dt;
        }
      }
  }
  return [...edges.values()].map((e) => ({ ...e, closeSeconds: +e.closeSeconds.toFixed(1), talkWhileCloseSeconds: +e.talkWhileCloseSeconds.toFixed(1) }));
}

// ---------- P7 tail: (r13)* + (r14)* -> [tool_2 extract] -> (r15) ----------
export function extractActCounts(utterances: Utterance[], labels: UtteranceLabel[], w?: Window): ActCountRow[] {
  const act = new Map(labels.map((l) => [l.utteranceId, l.act]));
  const m = new Map<string, ActCountRow>();
  for (const u of utterances) {
    if (w && (u.end < w.start || u.start > w.end)) continue;
    const a: DialogueAct = act.get(u.id) ?? 'other';
    const key = `${u.participant}|${a}`;
    if (!m.has(key)) m.set(key, { participant: u.participant, act: a, count: 0, seconds: 0 });
    const r = m.get(key)!;
    r.count++;
    r.seconds = +(r.seconds + (u.end - u.start)).toFixed(2);
  }
  return [...m.values()];
}

/** Everything the four coordinated views (r8, r10, r12, r16) are drawn from, optionally restricted to a window. */
export interface Derived {
  window?: Window;
  movement: MovementRow[]; // r7
  map: MapModel; // r10 data
  proximity: ProximityEdge[]; // r11
  acts: ActCountRow[]; // r15
}
export function derive(s: SessionState, w?: Window): Derived {
  return {
    window: w,
    movement: extractMovement(s.positions, w),
    map: composeMap(s.positions, s.audioFeatures, w),
    proximity: extractProximity(s.positions, s.audioFeatures, w),
    acts: extractActCounts(s.utterances, s.utteranceLabels, w),
  };
}

// ---------- P8: [human select] -> (r18) -> [tool_2 select] -> r8_2 … r16_2 + r19 ----------
export interface DetailModel {
  window: Window;
  speech: Record<string, Window[]>; // speaking segments per participant from r5
  utterances: (Utterance & { act: DialogueAct })[];
  labels: LabelRecord[];
}
export function selectWindow(s: SessionState, sel: TimeSelection): { filtered: Derived; detail: DetailModel } {
  const w = { start: Math.min(sel.start, sel.end), end: Math.max(sel.start, sel.end) };
  const act = new Map(s.utteranceLabels.map((l) => [l.utteranceId, l.act]));
  const speech: Record<string, Window[]> = {};
  for (const [p, rows] of byParticipant(s.audioFeatures)) {
    const segs: Window[] = [];
    for (const r of rows) {
      if (!r.speaking || !inWin(r.t, w)) continue;
      const last = segs[segs.length - 1];
      if (last && Math.abs(last.end - r.t) < 1e-6) last.end = r.t + 0.5;
      else segs.push({ start: r.t, end: r.t + 0.5 });
    }
    speech[p] = segs;
  }
  return {
    filtered: derive(s, w),
    detail: {
      window: w,
      speech,
      utterances: s.utterances.filter((u) => u.end >= w.start && u.start <= w.end).map((u) => ({ ...u, act: act.get(u.id) ?? 'other' })),
      labels: s.labels.filter((l) => inWin(l.time, w)),
    },
  };
}

// ---------- P9 / P10: (r20|r22)* -> [tool_2 execute] -> (r21|r23)* ----------
export interface CompareCard {
  participant: string;
  scope: string;
  speakingSeconds: number;
  utteranceCount: number;
  distance: number;
  meanSpeed: number;
  acts: Record<DialogueAct, number>;
  closest: { other: string; seconds: number } | null;
  speakingShare: number; // of all speaking time in scope
}
export function executeCompare(s: SessionState, selections: CompareSelection[], w?: Window): CompareCard[] {
  const feats = s.audioFeatures.filter((f) => inWin(f.t, w));
  const totalSpeaking = feats.filter((f) => f.speaking).length * 0.5;
  const movement = extractMovement(s.positions, w);
  const prox = extractProximity(s.positions, s.audioFeatures, w);
  const acts = extractActCounts(s.utterances, s.utteranceLabels, w);
  const scope = w ? `${w.start.toFixed(0)}–${w.end.toFixed(0)} s` : 'whole session';
  return selections.map(({ id }) => {
    const speakingSeconds = feats.filter((f) => f.participant === id && f.speaking).length * 0.5;
    const mv = movement.filter((m) => m.participant === id);
    const distance = mv.reduce((a, m) => a + m.speed * MOVE_WINDOW, 0);
    const actCounts = Object.fromEntries(DIALOGUE_ACTS.map((a) => [a, 0])) as Record<DialogueAct, number>;
    acts.filter((r) => r.participant === id).forEach((r) => (actCounts[r.act] += r.count));
    const edges = prox.filter((e) => e.a === id || e.b === id).sort((x, y) => y.closeSeconds - x.closeSeconds);
    const top = edges[0];
    return {
      participant: id,
      scope,
      speakingSeconds,
      utteranceCount: Object.values(actCounts).reduce((a, b) => a + b, 0),
      distance: +distance.toFixed(1),
      meanSpeed: mv.length ? +(mv.reduce((a, m) => a + m.speed, 0) / mv.length).toFixed(2) : 0,
      acts: actCounts,
      closest: top && top.closeSeconds > 0 ? { other: top.a === id ? top.b : top.a, seconds: top.closeSeconds } : null,
      speakingShare: totalSpeaking ? speakingSeconds / totalSpeaking : 0,
    };
  });
}

// ---------- P11: (r24) + (r19) -> [tool_2 execute] -> (r25) ----------
export interface MomentModel {
  time: number;
  positions: { participant: string; x: number; y: number; speaking: boolean }[];
  utterance: (Utterance & { act: DialogueAct }) | null;
  activeUtterances: (Utterance & { act: DialogueAct })[];
}
export function executeMoment(s: SessionState, m: MomentSelection): MomentModel {
  const feat = featureIndex(s.audioFeatures);
  const byP = byParticipant(s.positions);
  const act = new Map(s.utteranceLabels.map((l) => [l.utteranceId, l.act]));
  const withAct = (u: Utterance) => ({ ...u, act: act.get(u.id) ?? ('other' as DialogueAct) });
  const u = m.utteranceId ? s.utterances.find((x) => x.id === m.utteranceId) : undefined;
  return {
    time: m.time,
    positions: [...byP].flatMap(([p, rows]) => {
      const pos = positionAt(rows, m.time);
      return pos ? [{ participant: p, x: pos.x, y: pos.y, speaking: speakingAt(feat, p, m.time) }] : [];
    }),
    utterance: u ? withAct(u) : null,
    activeUtterances: s.utterances.filter((x) => x.start <= m.time + 0.25 && x.end >= m.time - 0.25).map(withAct),
  };
}
