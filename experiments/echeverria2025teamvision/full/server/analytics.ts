import {
  SPEECH_CODES,
  type Analytics,
  type CooccurrenceRow,
  type InteractionRow,
  type Interval,
  type PositionRow,
  type PriorityRow,
  type SpeechCode,
  type SpeechSegment,
  type Student,
  type Utterance,
  type VideoExcerpt,
  type WardLayout,
  type WardMapPoint,
} from './types.ts';

// ---- parameters (documented in NOTES.md) ----
export const LISTEN_DISTANCE_M = 2.5;
export const LISTEN_ANGLE_DEG = 60;
export const COOCCURRENCE_WINDOW_S = 30;
export const EXCERPT_SECONDS = 20;

type Frames = Array<{ t: number; rows: PositionRow[] }>;

/** Group position rows into time frames and return the sampling step. */
export function toFrames(rows: PositionRow[], start = -Infinity, end = Infinity): { frames: Frames; dt: number } {
  const byT = new Map<number, PositionRow[]>();
  for (const r of rows) {
    if (r.t < start || r.t >= end) continue;
    let a = byT.get(r.t);
    if (!a) byT.set(r.t, (a = []));
    a.push(r);
  }
  const frames = [...byT.entries()].sort((a, b) => a[0] - b[0]).map(([t, rows]) => ({ t, rows }));
  const diffs: number[] = [];
  for (let i = 1; i < frames.length; i++) diffs.push(frames[i].t - frames[i - 1].t);
  diffs.sort((a, b) => a - b);
  const dt = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 1;
  return { frames, dt };
}

const inZone = (r: { x: number; y: number }, z: { x: number; y: number; w: number; h: number }) =>
  r.x >= z.x && r.x <= z.x + z.w && r.y >= z.y && r.y <= z.y + z.h;

/** tool_2 [extract]: position_data_1 → priority_behaviours_1 */
export function extractPriorityBehaviours(rows: PositionRow[], layout: WardLayout, start = -Infinity, end = Infinity): PriorityRow[] {
  const { frames, dt } = toFrames(rows, start, end);
  const acc: Record<string, number> = {};
  for (const task of ['primary', 'secondary'] as const) {
    const zones = layout.zones.filter((z) => z.task === task);
    for (const f of frames) {
      const n = f.rows.filter((r) => zones.some((z) => inZone(r, z))).length;
      if (n === 0) continue;
      const key = `${task}:${n === 1 ? 'individual' : 'together'}`;
      acc[key] = (acc[key] ?? 0) + dt;
    }
  }
  const out: PriorityRow[] = [];
  for (const task of ['primary', 'secondary'] as const)
    for (const mode of ['individual', 'together'] as const) out.push({ task, mode, seconds: round(acc[`${task}:${mode}`] ?? 0) });
  return out;
}

function isSpeaking(speech: SpeechSegment[], student: string, t: number, dt: number): boolean {
  // speaking if any segment overlaps the sample's window [t, t+dt)
  return speech.some((s) => s.student === student && s.start < t + dt && s.end > t);
}

/** tool_2 [compose]: position_data_1 + speech_activity_1 + ward_layout_1 → ward_map_1 (points over the plan) */
export function composeWardMap(rows: PositionRow[], speech: SpeechSegment[], start = -Infinity, end = Infinity, maxPoints = 4000): WardMapPoint[] {
  const { frames, dt } = toFrames(rows, start, end);
  const stride = Math.max(1, Math.ceil((frames.length * (frames[0]?.rows.length ?? 1)) / maxPoints));
  const out: WardMapPoint[] = [];
  frames.forEach((f, i) => {
    if (i % stride) return;
    for (const r of f.rows) out.push({ student: r.student, x: r.x, y: r.y, speaking: isSpeaking(speech, r.student, f.t, dt * stride) });
  });
  return out;
}

/**
 * tool_2 [extract]: position_data_1 + speech_activity_1 → speaking_interactions_1
 * While A speaks, B is an addressee if B is within LISTEN_DISTANCE_M of A and inside A's
 * ±LISTEN_ANGLE_DEG field of view (body orientation).
 */
export function extractSpeakingInteractions(rows: PositionRow[], speech: SpeechSegment[], start = -Infinity, end = Infinity): InteractionRow[] {
  const { frames, dt } = toFrames(rows, start, end);
  const acc = new Map<string, number>();
  for (const f of frames) {
    for (const a of f.rows) {
      if (!isSpeaking(speech, a.student, f.t, dt)) continue;
      for (const b of f.rows) {
        if (b.student === a.student) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.hypot(dx, dy) > LISTEN_DISTANCE_M) continue;
        const bearing = (Math.atan2(dy, dx) * 180) / Math.PI;
        const diff = Math.abs((((bearing - a.orientation) % 360) + 540) % 360 - 180);
        if (diff > LISTEN_ANGLE_DEG) continue;
        const k = `${a.student}>${b.student}`;
        acc.set(k, (acc.get(k) ?? 0) + dt);
      }
    }
  }
  return [...acc.entries()].map(([k, s]) => {
    const [from, to] = k.split('>');
    return { from, to, seconds: round(s) };
  });
}

export function speakingSeconds(speech: SpeechSegment[], students: Student[], start = -Infinity, end = Infinity): Record<string, number> {
  const out: Record<string, number> = {};
  for (const st of students) out[st.id] = 0;
  for (const s of speech) {
    const d = Math.min(s.end, end) - Math.max(s.start, start);
    if (d > 0) out[s.student] = round((out[s.student] ?? 0) + d);
  }
  return out;
}

/** tool_2 [extract]: transcripts_1* + speech_codes_1* → code_cooccurrences_1 */
export function extractCodeCooccurrences(
  utterances: Utterance[],
  start = -Infinity,
  end = Infinity,
  window = COOCCURRENCE_WINDOW_S,
): { counts: Record<SpeechCode, number>; cooccurrences: CooccurrenceRow[] } {
  const counts = Object.fromEntries(SPEECH_CODES.map((c) => [c, 0])) as Record<SpeechCode, number>;
  const windows = new Map<number, Set<SpeechCode>>();
  for (const u of utterances) {
    if (!u.code || u.start < start || u.start >= end) continue;
    counts[u.code]++;
    const w = Math.floor(u.start / window);
    if (!windows.has(w)) windows.set(w, new Set());
    windows.get(w)!.add(u.code);
  }
  const pair = new Map<string, number>();
  for (const set of windows.values()) {
    const codes = SPEECH_CODES.filter((c) => set.has(c));
    for (let i = 0; i < codes.length; i++)
      for (let j = i + 1; j < codes.length; j++) {
        const k = `${codes[i]}|${codes[j]}`;
        pair.set(k, (pair.get(k) ?? 0) + 1);
      }
  }
  const cooccurrences = [...pair.entries()].map(([k, count]) => {
    const [a, b] = k.split('|') as [SpeechCode, SpeechCode];
    return { a, b, count };
  });
  return { counts, cooccurrences };
}

/** tool_2 [select] (video part): index a 20-second excerpt of simulation_video_1 for the interval */
export function videoExcerptFor(interval: Interval, duration: number): VideoExcerpt {
  let start: number;
  if (interval.kind === 'action') start = (interval.start + interval.end) / 2 - EXCERPT_SECONDS / 2;
  else start = interval.start;
  start = Math.max(0, Math.min(start, Math.max(0, duration - EXCERPT_SECONDS)));
  return { start: round(start), end: round(Math.min(duration, start + EXCERPT_SECONDS)) };
}

export interface SessionData {
  students: Student[];
  layout: WardLayout;
  positions: PositionRow[];
  speech: SpeechSegment[];
  utterances: Utterance[];
  duration: number;
  hasVideo: boolean;
}

/**
 * tool_2 [select]: given interval_1 (or the whole simulation), update all four
 * visualisations' data to that interval and index the matching video excerpt.
 */
export function buildAnalytics(d: SessionData, interval: Interval): Analytics {
  const { start, end } = interval;
  const { counts, cooccurrences } = extractCodeCooccurrences(d.utterances, start, end);
  return {
    interval,
    priorityBehaviours: extractPriorityBehaviours(d.positions, d.layout, start, end),
    intervalSeconds: round(end - start),
    wardMap: composeWardMap(d.positions, d.speech, start, end),
    speakingInteractions: extractSpeakingInteractions(d.positions, d.speech, start, end),
    speakingSeconds: speakingSeconds(d.speech, d.students, start, end),
    codeCounts: counts,
    codeCooccurrences: cooccurrences,
    utterances: d.utterances.filter((u) => u.start >= start && u.start < end),
    videoExcerpt: d.hasVideo && interval.kind !== 'whole' ? videoExcerptFor(interval, d.duration) : null,
  };
}

const round = (x: number) => Math.round(x * 10) / 10;
