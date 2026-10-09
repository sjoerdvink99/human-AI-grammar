// tool_6 match and tool_1 compose: deterministic retrieval and composition.
import type {
  AudioWindowFeatures, MemoryEvent, QueryEvent, RecipeKnowledge, RecipeSegment, RetrievedContext,
  SessionMemory, SoundDescription, TranscriptChunk, VisualDescription, Keyframe,
} from '../shared/types';

const STOP = new Set(
  'a an the and or but of to in on at for with is are was were be been it this that these those i you we my your do does did how what when where which who why can could should would will shall me us our please now just so then than there here have has had not no yes if as by from up out about into over again also very much many some any more most'.split(' '),
);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => w.replace(/(ing|ed|es|s)$/, '') || w);
}

function score(queryTokens: string[], text: string): number {
  const doc = tokens(text);
  if (!doc.length || !queryTokens.length) return 0;
  const set = new Set(doc);
  let hits = 0;
  for (const q of new Set(queryTokens)) if (set.has(q)) hits++;
  return hits / Math.sqrt(new Set(doc).size);
}

export function segmentText(s: RecipeSegment) {
  return `${s.transcript} ${s.visual.join(' ')} ${s.sound.join(' ')}`;
}

/** process 1, tool_1 compose: time-align transcript, visual and sound descriptions into recipe_knowledge */
export function composeRecipeKnowledge(args: {
  recipeId: string;
  title: string;
  videoUrl: string;
  duration: number;
  transcript: TranscriptChunk[];
  keyframes: Keyframe[];
  visual: VisualDescription[];
  sounds: SoundDescription[];
}): RecipeKnowledge {
  const { duration } = args;
  const kf = [...args.keyframes].sort((a, b) => a.time - b.time);
  const starts = kf.length ? kf.map((k) => k.time) : [0];
  starts[0] = 0;
  const segments: RecipeSegment[] = starts.map((start, i) => ({
    id: i + 1,
    start: round(start),
    end: round(i + 1 < starts.length ? starts[i + 1] : duration),
    transcript: '',
    visual: [],
    sound: [],
  }));
  const find = (t: number) => segments.find((s) => t >= s.start && t < s.end) ?? segments[segments.length - 1];
  for (const c of args.transcript) {
    const seg = find((c.start + c.end) / 2);
    seg.transcript = (seg.transcript + ' ' + c.text).trim();
  }
  for (const v of args.visual) find(v.time + 0.01).visual.push(v.description);
  for (const s of args.sounds) {
    for (const seg of segments) {
      if (s.start < seg.end && s.end > seg.start && !seg.sound.includes(s.description)) seg.sound.push(s.description);
    }
  }
  return {
    recipeId: args.recipeId,
    title: args.title,
    duration: round(duration),
    videoUrl: args.videoUrl,
    segments,
    createdAt: new Date().toISOString(),
  };
}

/** How many segments / memory events to retrieve for each query event. */
const EVENT_PROFILE: Record<QueryEvent, { segments: number; memory: number; neighbours: boolean }> = {
  step_navigation: { segments: 3, memory: 3, neighbours: true },
  ingredient: { segments: 5, memory: 2, neighbours: false },
  technique: { segments: 4, memory: 1, neighbours: false },
  timing: { segments: 4, memory: 3, neighbours: true },
  troubleshooting: { segments: 3, memory: 4, neighbours: true },
  progress: { segments: 2, memory: 8, neighbours: true },
  other: { segments: 3, memory: 3, neighbours: false },
};

/** process 3, tool_6 match: retrieve recipe segments and session events relevant to the query */
export function matchContext(args: {
  query: string;
  event: QueryEvent;
  knowledge: RecipeKnowledge;
  memory: SessionMemory;
  sceneObservation: string | null;
  currentSegmentId: number | null;
}): RetrievedContext {
  const profile = EVENT_PROFILE[args.event];
  const q = tokens(args.query);
  const scored = args.knowledge.segments.map((s) => ({ ...s, score: round(score(q, segmentText(s)), 3) }));
  const chosen = new Map<number, RecipeSegment & { score: number }>();
  for (const s of [...scored].sort((a, b) => b.score - a.score).slice(0, profile.segments)) if (s.score > 0) chosen.set(s.id, s);
  if (profile.neighbours && args.currentSegmentId != null) {
    for (const id of [args.currentSegmentId, args.currentSegmentId + 1]) {
      const s = scored.find((x) => x.id === id);
      if (s) chosen.set(s.id, s);
    }
  }
  if (chosen.size === 0) for (const s of scored.slice(0, Math.min(3, scored.length))) chosen.set(s.id, s);
  return {
    current_scene: args.sceneObservation,
    current_segment_id: args.currentSegmentId,
    segments: [...chosen.values()].sort((a, b) => a.start - b.start),
    memory: matchMemory(args.query, args.memory, profile.memory),
  };
}

/** tool_6 match over session_memory: keyword overlap plus a recency bonus */
export function matchMemory(query: string, memory: SessionMemory, k = 8): (MemoryEvent & { score: number })[] {
  const q = tokens(query);
  const n = memory.events.length;
  const scored = memory.events.map((e, i) => ({ ...e, score: round(score(q, e.text) + 0.15 * ((i + 1) / Math.max(1, n)), 3) }));
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .sort((a, b) => a.id - b.id);
}

/** process 3, tool_1 compose: grounded_prompt from query, event and retrieved_context */
export function composeGroundedPrompt(query: string, event: QueryEvent, ctx: RetrievedContext): string {
  const segs = ctx.segments
    .map((s) => `[segment ${s.id}, ${fmt(s.start)}–${fmt(s.end)}]\n  said: ${s.transcript || '(nothing)'}\n  shown: ${s.visual.join(' | ') || '(n/a)'}\n  heard: ${s.sound.join(' | ') || '(n/a)'}`)
    .join('\n');
  const mem = ctx.memory.map((e) => `- [${clock(e.t)}] ${e.kind}: ${e.text}`).join('\n');
  return [
    `Question type: ${event}`,
    `Cook's question: "${query}"`,
    '',
    `What the camera sees right now: ${ctx.current_scene ?? '(no camera observation yet)'}`,
    `Recipe segment the cook seems to be at: ${ctx.current_segment_id ?? 'unknown'}`,
    '',
    'Relevant parts of the recipe video:',
    segs || '(none)',
    '',
    'Relevant moments from this cooking session:',
    mem || '(none yet)',
  ].join('\n');
}

/** local wall-clock time of a memory event, as the cook sees it */
export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function fmt(t: number) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function round(x: number, d = 2) {
  const p = 10 ** d;
  return Math.round(x * p) / p;
}

export type { AudioWindowFeatures };
