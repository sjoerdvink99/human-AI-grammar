// Deterministic tool steps: [tool compose], [tool translate], resampling, timeline helpers.
import { ACTION_NAMES, ActionVector, normalize, topActions } from './actions.ts';
import { CharId, FPS, Point, SceneMotion, Segment, Setting, Story, Track, UserMotion, other } from './types.ts';

export const clamp01 = (v: number, lo = 0.04, hi = 0.96) => Math.min(hi, Math.max(lo, v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Keypoints [t(0..1), x, y] → track of `frames` points (linear interpolation). */
export function resampleKeypoints(keys: [number, number, number][], frames: number): Track {
  const pts = [...keys]
    .filter((k) => k.length >= 3 && k.every((n) => Number.isFinite(n)))
    .map(([t, x, y]) => [Math.min(1, Math.max(0, t)), clamp01(x), clamp01(y)] as [number, number, number])
    .sort((a, b) => a[0] - b[0]);
  if (pts.length === 0) throw new Error('no valid keypoints');
  if (pts[0][0] > 0) pts.unshift([0, pts[0][1], pts[0][2]]);
  if (pts[pts.length - 1][0] < 1) pts.push([1, pts[pts.length - 1][1], pts[pts.length - 1][2]]);
  const out: Track = [];
  for (let f = 0; f < frames; f++) {
    const t = frames === 1 ? 0 : f / (frames - 1);
    let j = 0;
    while (j < pts.length - 2 && pts[j + 1][0] < t) j++;
    const [t0, x0, y0] = pts[j];
    const [t1, x1, y1] = pts[j + 1];
    const u = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
    out.push({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u });
  }
  return out;
}

/** Downsample a track to n keypoints [t, x, y] for model prompts. */
export function toKeypoints(track: Track, n = 8): [number, number, number][] {
  if (track.length === 0) return [];
  const out: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const idx = Math.round((i / (n - 1)) * (track.length - 1));
    out.push([r2(i / (n - 1)), r2(track[idx].x), r2(track[idx].y)]);
  }
  return out;
}

/** Shift the start of a track so it begins at `start` (generated motion must continue from the current position). */
export function anchorTrack(track: Track, start: Point): Track {
  if (track.length === 0) return track;
  const dx = start.x - track[0].x;
  const dy = start.y - track[0].y;
  // Fade the correction out over the first third so the end position stays close to what the model intended.
  const fade = Math.max(1, Math.floor(track.length / 3));
  return track.map((p, i) => {
    const w = i < fade ? 1 - i / fade : 0;
    return { x: clamp01(p.x + dx * w), y: clamp01(p.y + dy * w) };
  });
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function pathLength(t: Track): number {
  let s = 0;
  for (let i = 1; i < t.length; i++) s += dist(t[i - 1], t[i]);
  return s;
}

/** Hold a point for `frames` frames (a character standing still). */
export const stillTrack = (p: Point, frames: number): Track => Array.from({ length: frames }, () => ({ ...p }));

/** Motion summary given to the motion recognition models together with keypoints. */
export function motionFeatures(m: Partial<Record<CharId, Track>>) {
  const feats: Record<string, unknown> = {};
  for (const c of ['A', 'B'] as CharId[]) {
    const t = m[c];
    if (!t || t.length === 0) continue;
    const net = dist(t[0], t[t.length - 1]);
    feats[c] = {
      keypoints: toKeypoints(t),
      path_length: r2(pathLength(t)),
      net_displacement: r2(net),
      mean_speed_per_s: r2((pathLength(t) / Math.max(1, t.length)) * FPS),
    };
  }
  const a = m.A, b = m.B;
  if (a && b && a.length && b.length) {
    const n = Math.min(a.length, b.length);
    let minD = Infinity;
    for (let i = 0; i < n; i++) minD = Math.min(minD, dist(a[i], b[i]));
    feats.distance = {
      start: r2(dist(a[0], b[0])),
      end: r2(dist(a[n - 1], b[n - 1])),
      min: r2(minD),
    };
  }
  feats.duration_s = r2(Math.max(m.A?.length ?? 0, m.B?.length ?? 0) / FPS);
  return feats;
}

/**
 * [tool compose] for motion: user-controlled tracks are kept exactly; generated tracks fill the rest.
 * Produces scene_motion / generated_motion / combined_motion.
 */
export function composeMotion(
  user: UserMotion,
  active: CharId,
  proactive: Track | undefined,
  reactive: Track | undefined,
): SceneMotion {
  const pick = (c: CharId): Track => {
    const u = user[c];
    if (u && u.length) return u;
    const g = c === active ? proactive : reactive;
    if (!g) throw new Error(`no motion for character ${c}`);
    return g;
  };
  const A = pick('A');
  const B = pick('B');
  const n = Math.max(A.length, B.length);
  const pad = (t: Track) => (t.length >= n ? t : [...t, ...stillTrack(t[t.length - 1], n - t.length)]);
  return { A: pad(A), B: pad(B) };
}

/** soft_prompt: the action vector mapped into the language model's input space. */
export interface SoftPrompt {
  /** sharpened action vector, same dimensions as ACTION_NAMES */
  vector: number[];
  /** the action tokens that carry weight, strongest first */
  tokens: { name: string; weight: number }[];
}

/**
 * [tool translate]: action_embedding → soft_prompt.
 * The language model behind the CLI accepts only text, so the "input space" is a sharpened
 * distribution over action tokens, serialized as numbers in the narration prompt.
 */
export function toSoftPrompt(embedding: ActionVector, temperature = 0.5): SoftPrompt {
  const sharpened = normalize(embedding.map((w) => Math.pow(Math.max(w, 0), 1 / temperature)));
  const vector = sharpened.map((w) => (w < 0.03 ? 0 : r2(w)));
  return { vector, tokens: topActions(normalize(vector), 3).filter((t) => t.weight > 0) };
}

export function storyContext(setting: Setting, story: Story, upTo?: number): string {
  const segs = story.segments.slice(0, upTo ?? story.segments.length);
  const told = segs.map((s) => s.sentence.trim()).filter(Boolean);
  return [
    `Title: ${setting.title || '(untitled)'}`,
    `Scene: ${setting.scene || '(unspecified)'}`,
    `Character A: ${setting.characters.A.name} — ${setting.characters.A.description}`,
    `Character B: ${setting.characters.B.name} — ${setting.characters.B.description}`,
    `Story so far: ${told.length ? told.join(' ') : '(nothing yet — this is the first sentence)'}`,
  ].join('\n');
}

/** narration_prompt: story context combined with the action soft prompt (instruction multimodal). */
export interface NarrationPrompt {
  context: string;
  softPrompt: SoftPrompt;
  activeName: string;
  otherName: string;
  dimensions: string[];
}

/** [tool compose] (process 4 / 10): story context + soft prompt + active character → narration_prompt. */
export function composeNarrationPrompt(
  setting: Setting,
  story: Story,
  segmentIndex: number,
  active: CharId,
  softPrompt: SoftPrompt,
): NarrationPrompt {
  return {
    context: storyContext(setting, story, segmentIndex),
    softPrompt,
    activeName: setting.characters[active].name,
    otherName: setting.characters[other(active)].name,
    dimensions: ACTION_NAMES,
  };
}

/** [tool compose] (process 5): setting + direction → sentence_prompt (instruction language). */
export function composeSentencePrompt(setting: Setting, story: Story, direction: string): string {
  return `${storyContext(setting, story)}\nDirection for the next sentence: ${direction.trim() || '(none — continue naturally)'}`;
}

/** Timeline helpers used by playback ([tool execute]) and revision. */
export function segmentOffsets(story: Story): number[] {
  const offs: number[] = [];
  let acc = 0;
  for (const s of story.segments) {
    offs.push(acc);
    acc += s.motion.A.length;
  }
  return offs;
}

export function totalFrames(story: Story): number {
  return story.segments.reduce((a, s) => a + s.motion.A.length, 0);
}

/** Locate a global frame: which segment and which local frame. */
export function locateFrame(story: Story, frame: number): { seg: number; local: number } | null {
  if (frame < 0 || !Number.isInteger(frame)) return null;
  let acc = 0;
  for (let i = 0; i < story.segments.length; i++) {
    const n = story.segments[i].motion.A.length;
    if (frame < acc + n) return { seg: i, local: frame - acc };
    acc += n;
  }
  return null;
}

/** playback_1: positions and aligned sentence at a global frame. */
export function frameAt(story: Story, frame: number): { A: Point; B: Point; seg: number; sentence: string } | null {
  const loc = locateFrame(story, frame);
  if (!loc) return null;
  const s: Segment = story.segments[loc.seg];
  return { A: s.motion.A[loc.local], B: s.motion.B[loc.local], seg: loc.seg, sentence: s.sentence };
}

/** Overwrite one character's track inside a segment from a local frame on (process 9). */
export function overwriteTrack(motion: SceneMotion, c: CharId, fromLocal: number, points: Track): SceneMotion {
  const t = [...motion[c]];
  for (let i = 0; i < points.length && fromLocal + i < t.length; i++) t[fromLocal + i] = points[i];
  return { ...motion, [c]: t };
}
