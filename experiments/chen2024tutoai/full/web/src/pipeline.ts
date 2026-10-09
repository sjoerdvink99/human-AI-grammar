// Orchestrates processes 1–3 (automatic extraction) and seeds process 4 defaults.
import { api } from './api';
import { FrameGrabber, cropFrame } from './lib/frames';
import { selectThumbnailCandidates } from './lib/shots';
import { extractObjectRegions, bestFrameFor } from './lib/objectFrames';
import { matchStepObjects } from './lib/match';
import { composeDependencies } from './lib/graph';
import { addFrames, getState, setState, setStatus, type TransformId } from './store';
import type { ObjectImage, Step, TutorialObject } from './types';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function step<T>(id: TransformId, fn: (progress: (f: number) => void) => Promise<T>): Promise<T> {
  setStatus(id, { status: 'running', progress: 0 });
  try {
    const out = await fn((f) => setStatus(id, { status: 'running', progress: f }));
    setStatus(id, { status: 'done', progress: 1 });
    return out;
  } catch (e) {
    setStatus(id, { status: 'error', error: errMsg(e) });
    throw e;
  }
}

function payload() {
  const s = getState();
  return { transcript: s.transcript_1, duration: s.video_1?.duration, title: s.title };
}

/** Process 1: [model_1 extract]~ then [model_2 select] */
export async function runProcess1() {
  setState({ steps_1: null, thumbnail_candidates_1: null, step_objects_1: null, dependencies_1: null });
  const steps = await step('P1.1', async () => (await api<{ steps: Step[] }>('/api/extract/steps', payload())).steps);
  if (!steps.length) throw new Error('model_1 returned no steps');
  setState({ steps_1: steps });
  const p3 = maybeRunProcess3();
  const v = getState().video_1!;
  const res = await step('P1.2', (progress) => selectThumbnailCandidates(new FrameGrabber(v.url), v.duration, steps, progress));
  addFrames(res.frames);
  setState({ thumbnail_candidates_1: res.candidates });
  await p3;
}

/** Process 2: [model_1 extract]~ then [model_3 extract] */
export async function runProcess2() {
  setState({ objects_1: null, object_frames_1: null, object_regions_1: null, step_objects_1: null, dependencies_1: null });
  const names = await step('P2.1', async () => (await api<{ objects: string[] }>('/api/extract/objects', payload())).objects);
  const objects: TutorialObject[] = names.map((name, i) => ({ id: `o${i + 1}`, name }));
  setState({ objects_1: objects });
  const p3 = maybeRunProcess3();
  const v = getState().video_1!;
  const res = await step('P2.2', (progress) =>
    extractObjectRegions(new FrameGrabber(v.url), objects, getState().transcript_1, v.duration, progress));
  addFrames(res.frames);
  setState({ object_frames_1: res.objectFrames, object_regions_1: res.regions });
  await p3;
}

/** Process 3: [tool_1 match] then [tool_2 compose]; starts when steps_1 and objects_1 both exist. */
export async function maybeRunProcess3() {
  const { steps_1, objects_1 } = getState();
  if (!steps_1 || !objects_1) return;
  const so = await step('P3.1', async () => matchStepObjects(steps_1, objects_1));
  setState({ step_objects_1: so });
  const deps = await step('P3.2', async () => composeDependencies(steps_1, so));
  setState({ dependencies_1: deps });
}

export async function runExtraction() {
  setState({ phase: 'extract', status: {}, frames: {} });
  await Promise.allSettled([runProcess1(), runProcess2()]);
}

export function extractionComplete() {
  const s = getState();
  return !!(s.steps_1 && s.thumbnail_candidates_1 && s.objects_1 && s.object_frames_1 && s.object_regions_1 && s.step_objects_1 && s.dependencies_1);
}

/** Seed process 4 with the AI defaults (skipping a task keeps these). */
export async function startReview() {
  const s = getState();
  const thumbnails: Record<string, string> = {};
  for (const st of s.steps_1!) {
    const c = s.thumbnail_candidates_1![st.id];
    if (c?.length) thumbnails[st.id] = c[Math.floor((c.length - 1) / 2)];
  }
  const images: Record<string, ObjectImage> = {};
  for (const o of s.objects_1!) {
    const k = bestFrameFor(o.id, s.object_frames_1!, s.object_regions_1!);
    if (k && s.frames[k]) images[o.id] = { frameKey: k, dataUrl: await cropFrame(s.frames[k].dataUrl, s.object_regions_1![o.id]?.[k]) };
  }
  setState({
    phase: 'review',
    task: 0,
    tasksDone: {},
    steps_2: structuredClone(s.steps_1),
    thumbnails_1: thumbnails,
    objects_2: structuredClone(s.objects_1),
    step_objects_2: structuredClone(s.step_objects_1),
    object_regions_2: structuredClone(s.object_regions_1),
    object_images_1: images,
    dependencies_2: structuredClone(s.dependencies_1),
    dependencies_3: structuredClone(s.dependencies_1),
    creator_frames: {},
    tutorial_1: null,
  });
}
