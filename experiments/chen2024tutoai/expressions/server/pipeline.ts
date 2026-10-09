// Processes 1–3: the model steps and the automatic pipeline that links them.
import { join } from 'node:path';
import { callModelJson } from './model.ts';
import { framesDir, loadProject, updateProject } from './store.ts';
import { composeDependencies, matchStepObjects } from './tools.ts';
import { transcriptAsText } from './transcript.ts';
import type {
  Frame,
  ObjectFrame,
  ObjectRegion,
  Project,
  Step,
  ThumbnailCandidates,
  TranscriptSegment,
  TutorialObject,
  VideoInfo,
} from './types.ts';

// ---------- helpers ----------

function fail(msg: string): never {
  throw new Error(msg);
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, field: string, max = 2000): string =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fail(`"${field}" must be a non-empty string`);
const num = (v: unknown, field: string): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fail(`"${field}" must be a number`);

/** Evenly pick up to n items, always keeping the first and last. */
export function subsample<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  if (n <= 1) return [items[Math.floor(items.length / 2)]];
  return Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

const MODEL_1_SYSTEM =
  'You are model_1 in a tool that turns instructional (how-to) videos into illustrated step-by-step tutorials. ' +
  'You read the transcript of a video and extract structured information. Answer with JSON only.';
const MODEL_2_SYSTEM =
  'You are model_2 in a tool that turns how-to videos into tutorials. You look at video frames and select the ' +
  'frames that best illustrate a step. Use the Read tool to view every image file you are given. Answer with JSON only.';
const MODEL_3_SYSTEM =
  'You are model_3, a visual object locator in a tool that turns how-to videos into tutorials. You look at video ' +
  'frames and find where named objects are visible, returning tight bounding boxes. Use the Read tool to view every ' +
  'image file you are given. Answer with JSON only.';

// ---------- process 1 ----------

/** [model_1 extract]~ : video_1 + transcript_1 -> steps_1* */
export async function extractSteps(video: VideoInfo, transcript: TranscriptSegment[]): Promise<Step[]> {
  const duration = video.duration;
  const prompt = `The video is ${duration.toFixed(1)} seconds long. Its transcript, with [start-end] times in seconds:

${transcriptAsText(transcript)}

Split the procedure shown in the video into its main steps, in the order they happen (usually 3 to 12 steps).
Skip intros, sponsor messages and outros unless they contain an action.
For each step give:
- "title": a short imperative title (max 8 words), e.g. "Whisk the eggs and sugar"
- "description": 1-3 sentences explaining how to do the step, using details from the transcript
- "start" and "end": the time span in seconds within the video where the step is shown

Return JSON: {"steps": [{"title": "...", "description": "...", "start": 0, "end": 0}]}`;

  return callModelJson({ role: 'model_1', system: MODEL_1_SYSTEM, prompt }, (v) => {
    if (!isObj(v) || !Array.isArray(v.steps)) fail('expected {"steps": [...]}');
    const raw = v.steps as unknown[];
    if (raw.length < 1 || raw.length > 30) fail('expected between 1 and 30 steps');
    const steps = raw.map((s, i) => {
      if (!isObj(s)) fail(`step ${i} is not an object`);
      let start = Math.max(0, num(s.start, `steps[${i}].start`));
      let end = num(s.end, `steps[${i}].end`);
      if (duration > 0) {
        start = Math.min(start, duration);
        end = Math.min(end, duration);
      }
      if (end <= start) end = Math.min(start + 1, duration || start + 1);
      return {
        id: `s${i + 1}`,
        title: str(s.title, `steps[${i}].title`, 120),
        description: str(s.description, `steps[${i}].description`),
        start: Math.round(start * 10) / 10,
        end: Math.round(end * 10) / 10,
      };
    });
    return steps.sort((a, b) => a.start - b.start);
  });
}

/** Frames whose time falls inside the step; falls back to the frames nearest the step's middle. */
export function framesForInterval(frames: Frame[], start: number, end: number, max: number): Frame[] {
  const inside = frames.filter((f) => f.t >= start && f.t <= end);
  if (inside.length >= 2) return subsample(inside, max);
  const mid = (start + end) / 2;
  return [...frames].sort((a, b) => Math.abs(a.t - mid) - Math.abs(b.t - mid)).slice(0, Math.min(3, max)).sort((a, b) => a.t - b.t);
}

/** [model_2 select] : video_1 (frames) + steps_1* -> thumbnail_candidates_1* */
export async function selectThumbnailCandidates(project: Project, steps: Step[]): Promise<ThumbnailCandidates[]> {
  const dir = framesDir(project.id);
  return mapLimit(steps, 4, async (step) => {
    const offered = framesForInterval(project.frames, step.start, step.end, 6);
    if (offered.length === 0) return { stepId: step.id, frameIds: [], reason: 'No frames available.' };
    const prompt = `Tutorial step: "${step.title}"
${step.description}
(shown between ${step.start}s and ${step.end}s of the video)

Candidate frames — view each one with the Read tool:
${offered.map((f) => `- ${f.id} (t=${f.t.toFixed(1)}s): ${join(dir, `${f.id}.jpg`)}`).join('\n')}

Choose up to 3 frames that would make the best thumbnail for this step: the action or its result is clearly visible,
the image is sharp, and it is not a title card or a talking head. Rank them best first.
Return JSON: {"frameIds": ["<id>", ...], "reason": "<one sentence on why the first frame is best>"}`;
    const ids = new Set(offered.map((f) => f.id));
    return callModelJson({ role: 'model_2', system: MODEL_2_SYSTEM, prompt, imageDirs: [dir] }, (v) => {
      if (!isObj(v) || !Array.isArray(v.frameIds)) fail('expected {"frameIds": [...], "reason": "..."}');
      const frameIds = [...new Set((v.frameIds as unknown[]).filter((x): x is string => typeof x === 'string' && ids.has(x)))].slice(0, 3);
      if (frameIds.length === 0) fail(`frameIds must contain ids from: ${[...ids].join(', ')}`);
      return { stepId: step.id, frameIds, reason: typeof v.reason === 'string' ? v.reason.slice(0, 300) : '' };
    });
  });
}

// ---------- process 2 ----------

/** [model_1 extract]~ : video_1 + transcript_1 -> objects_1* */
export async function extractObjects(video: VideoInfo, transcript: TranscriptSegment[]): Promise<TutorialObject[]> {
  const prompt = `The video is ${video.duration.toFixed(1)} seconds long. Its transcript, with [start-end] times in seconds:

${transcriptAsText(transcript)}

List the physical objects the viewer needs or handles to follow this tutorial: tools, materials, ingredients,
components, devices. Include only concrete things that are likely visible in the video, not actions or abstract ideas.
Use short canonical names as they are said in the transcript (e.g. "whisk", "mixing bowl", "2 eggs" -> "eggs").
Give each a short "note" (quantity, size or role), or an empty string.

Return JSON: {"objects": [{"name": "...", "note": "..."}]}`;

  return callModelJson({ role: 'model_1', system: MODEL_1_SYSTEM, prompt }, (v) => {
    if (!isObj(v) || !Array.isArray(v.objects)) fail('expected {"objects": [...]}');
    const seen = new Set<string>();
    const objects: TutorialObject[] = [];
    for (const [i, o] of (v.objects as unknown[]).entries()) {
      if (!isObj(o)) fail(`objects[${i}] is not an object`);
      const name = str(o.name, `objects[${i}].name`, 60);
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      objects.push({ id: `o${objects.length + 1}`, name, note: typeof o.note === 'string' ? o.note.slice(0, 200) : '' });
    }
    if (objects.length === 0) fail('expected at least one object');
    return objects.slice(0, 30);
  });
}

/** [model_3 extract] : video_1 (frames) + transcript_1 + objects_1* -> object_frames_1* + object_regions_1* */
export async function locateObjects(
  project: Project,
  objects: TutorialObject[],
): Promise<{ frames: ObjectFrame[]; regions: ObjectRegion[] }> {
  const dir = framesDir(project.id);
  const offered = subsample(project.frames, 16);
  const mentions = objects.map((o) => {
    const word = o.name.toLowerCase().split(/\s+/).pop() ?? '';
    const times = project.transcript_1
      .filter((s) => s.text.toLowerCase().includes(word.replace(/s$/, '')))
      .slice(0, 5)
      .map((s) => `${s.start.toFixed(0)}s`);
    return `- ${o.id}: "${o.name}"${o.note ? ` (${o.note})` : ''}${times.length ? ` — mentioned at ${times.join(', ')}` : ''}`;
  });
  const prompt = `Objects to find:
${mentions.join('\n')}

Video frames — view each one with the Read tool:
${offered.map((f) => `- ${f.id} (t=${f.t.toFixed(1)}s): ${join(dir, `${f.id}.jpg`)}`).join('\n')}

For each object, find up to 2 frames in which it is clearly visible and give a tight bounding box around it in each.
Boxes are [x0, y0, x1, y1] normalised to the image size (0,0 = top-left, 1,1 = bottom-right).
Leave out objects that are not visible in any frame.
Return JSON: {"detections": [{"objectId": "o1", "frameId": "f003", "box": [0.1, 0.2, 0.4, 0.6]}]}`;

  const frameIds = new Set(offered.map((f) => f.id));
  const objectIds = new Set(objects.map((o) => o.id));
  return callModelJson(
    { role: 'model_3', system: MODEL_3_SYSTEM, prompt, imageDirs: [dir], timeoutMs: 10 * 60_000 },
    (v) => {
      if (!isObj(v) || !Array.isArray(v.detections)) fail('expected {"detections": [...]}');
      const regions: ObjectRegion[] = [];
      for (const d of v.detections as unknown[]) {
        if (!isObj(d) || typeof d.objectId !== 'string' || typeof d.frameId !== 'string') continue;
        if (!objectIds.has(d.objectId) || !frameIds.has(d.frameId)) continue;
        if (!Array.isArray(d.box) || d.box.length !== 4 || !d.box.every((n) => typeof n === 'number')) continue;
        const b = (d.box as number[]).map((n) => Math.min(1, Math.max(0, n > 1.0001 ? n / 1000 : n)));
        const box: ObjectRegion['box'] = [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
        if (box[2] - box[0] < 0.01 || box[3] - box[1] < 0.01) continue;
        if (regions.filter((r) => r.objectId === d.objectId).length >= 2) continue;
        if (regions.some((r) => r.objectId === d.objectId && r.frameId === d.frameId)) continue;
        regions.push({ objectId: d.objectId, frameId: d.frameId, box });
      }
      if ((v.detections as unknown[]).length > 0 && regions.length === 0) fail('no detection used a valid objectId, frameId and box');
      return { frames: regions.map(({ objectId, frameId }) => ({ objectId, frameId })), regions };
    },
  );
}

// ---------- orchestration (triggers) ----------

const running = new Set<string>();

function setStatus(id: string, key: 'p1' | 'p2' | 'p3', status: Project['processes']['p1']['status'], message = '') {
  updateProject(id, (p) => (p.processes[key] = { status, message }));
}

async function runProcess1(id: string) {
  const p = loadProject(id)!;
  setStatus(id, 'p1', 'running', 'model_1 is extracting steps from the transcript…');
  const steps = await extractSteps(p.video_1!, p.transcript_1);
  updateProject(id, (q) => {
    q.steps_1 = steps;
    q.steps_2 = null;
    q.thumbnail_candidates_1 = null;
    q.thumbnails_1 = {};
  });
  setStatus(id, 'p1', 'running', `model_2 is choosing thumbnail frames for ${steps.length} steps…`);
  const candidates = await selectThumbnailCandidates(loadProject(id)!, steps);
  updateProject(id, (q) => (q.thumbnail_candidates_1 = candidates));
  setStatus(id, 'p1', 'done', `${steps.length} steps`);
}

async function runProcess2(id: string) {
  const p = loadProject(id)!;
  setStatus(id, 'p2', 'running', 'model_1 is extracting objects from the transcript…');
  const objects = await extractObjects(p.video_1!, p.transcript_1);
  updateProject(id, (q) => {
    q.objects_1 = objects;
    q.objects_2 = null;
    q.object_frames_1 = null;
    q.object_regions_1 = null;
    q.object_regions_2 = null;
    q.object_images_1 = {};
  });
  setStatus(id, 'p2', 'running', `model_3 is locating ${objects.length} objects in video frames…`);
  const { frames, regions } = await locateObjects(loadProject(id)!, objects);
  updateProject(id, (q) => {
    q.object_frames_1 = frames;
    q.object_regions_1 = regions;
  });
  setStatus(id, 'p2', 'done', `${objects.length} objects, ${regions.length} located`);
}

/** Process 3 runs automatically once steps_1 and objects_1 exist. */
function runProcess3(id: string) {
  const p = loadProject(id)!;
  if (!p.steps_1 || !p.objects_1) return;
  setStatus(id, 'p3', 'running', 'matching steps to objects…');
  // First run: steps_1. When only process 2 was regenerated, keep the human's edited steps (steps_2).
  const steps = p.steps_2 ?? p.steps_1;
  const stepObjects = matchStepObjects(steps, p.objects_1, p.transcript_1); // [tool_1 match]
  const deps = composeDependencies(steps, stepObjects); // [tool_2 compose]
  updateProject(id, (q) => {
    q.step_objects_1 = stepObjects;
    q.dependencies_1 = deps;
    q.step_objects_2 = null;
    q.dependencies_2 = null;
    q.dependencies_3 = null;
  });
  setStatus(id, 'p3', 'done', `${deps.edges.length} dependencies`);
}

async function guarded(id: string, key: 'p1' | 'p2', fn: (id: string) => Promise<void>) {
  try {
    await fn(id);
  } catch (e) {
    console.error(`[pipeline] ${key} failed`, e);
    setStatus(id, key, 'error', (e as Error).message);
    throw e;
  }
}

/** Trigger: uploading video_1 + transcript_1 starts processes 1 and 2 in parallel; process 3 follows both.
 *  `which` lets the user regenerate one generative process; process 3 then reruns. */
export function startPipeline(id: string, which: 'all' | 'p1' | 'p2' = 'all'): boolean {
  if (running.has(id)) return false;
  running.add(id);
  const jobs: Promise<void>[] = [];
  if (which !== 'p2') jobs.push(guarded(id, 'p1', runProcess1));
  if (which !== 'p1') jobs.push(guarded(id, 'p2', runProcess2));
  setStatus(id, 'p3', 'idle', 'waiting for processes 1 and 2');
  Promise.allSettled(jobs)
    .then((results) => {
      if (results.every((r) => r.status === 'fulfilled')) runProcess3(id);
      else setStatus(id, 'p3', 'error', 'an earlier process failed');
    })
    .finally(() => running.delete(id));
  return true;
}

export const isRunning = (id: string) => running.has(id);
