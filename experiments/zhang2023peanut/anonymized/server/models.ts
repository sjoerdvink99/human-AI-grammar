// Model steps of process 1. One prompt per operation, built only from the representations in the preceding state.
import { callModel } from './llm';
import { DETECTOR_CLASSES, type AudioClip, type Box, type DetectorClass, type Frame, type Proposal, type ScorerWeights } from '../shared/types';
import { calibrate, clampBox, iou, uid } from '../shared/tools';

/** r5 enters prompts as a deterministic description of the audio clip (the CLI cannot hear audio). */
export function describeAudio(clip: AudioClip | undefined): string {
  if (!clip) return 'No audio available for this moment.';
  const f = clip.features;
  const loud = f.rms > 0.1 ? 'loud' : f.rms > 0.03 ? 'moderate' : f.rms > 0.008 ? 'quiet' : 'near-silent';
  return `Audio from ${clip.start.toFixed(2)}s to ${clip.end.toFixed(2)}s: ${loud} (RMS ${f.rms.toFixed(3)}, peak ${f.peak.toFixed(2)}), ` +
    `zero-crossing rate ${f.zcr.toFixed(3)}; ${f.speechLikely ? 'speech-like signal likely present' : 'no speech-like signal detected'}.`;
}

const boxSchema = {
  type: 'object',
  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
  required: ['x', 'y', 'w', 'h'],
};

function validBox(b: any): b is Box {
  return b && ['x', 'y', 'w', 'h'].every((k) => typeof b[k] === 'number' && isFinite(b[k])) && b.w > 0 && b.h > 0;
}

// ---------- [model_1 extract] r4 + r5 -> r6* + r7* ----------
export async function detectRegions(frame: Frame, framePath: string, clip: AudioClip | undefined, max = 8):
  Promise<Pick<Proposal, 'box' | 'detectorClass'>[]> {
  const res = await callModel<{ regions: { box: Box; detectorClass: string }[] }>({
    role: 'model_1',
    system: 'You are a visual region detector for a video annotation tool. You output bounding boxes only, as JSON.',
    prompt:
      `Detect up to ${max} salient regions in this video frame (t=${frame.time.toFixed(2)}s). ` +
      `For each region give a tight bounding box normalised to the image: x,y = top-left corner, w,h = width and height, all between 0 and 1. ` +
      `Classify each region as one of: ${DETECTOR_CLASSES.join(', ')}. Prefer people, faces, animals, vehicles and readable text; skip background.\n` +
      `Context — ${describeAudio(clip)}`,
    schema: {
      type: 'object',
      properties: {
        regions: {
          type: 'array',
          items: { type: 'object', properties: { box: boxSchema, detectorClass: { type: 'string', enum: [...DETECTOR_CLASSES] } }, required: ['box', 'detectorClass'] },
        },
      },
      required: ['regions'],
    },
    imagePaths: [framePath],
  });
  const out: Pick<Proposal, 'box' | 'detectorClass'>[] = [];
  for (const r of res.regions ?? []) {
    if (!validBox(r.box)) continue;
    const box = clampBox(r.box);
    if (box.w * box.h < 0.0004) continue;
    if (out.some((o) => iou(o.box, box) > 0.8)) continue; // drop duplicates
    const cls = (DETECTOR_CLASSES as readonly string[]).includes(r.detectorClass) ? (r.detectorClass as DetectorClass) : 'object';
    out.push({ box, detectorClass: cls });
  }
  return out.slice(0, max);
}

const listRegions = (ps: Pick<Proposal, 'box' | 'detectorClass' | 'label'>[]) =>
  ps.map((p, i) => `#${i}: ${p.detectorClass}${p.label ? ` → “${p.label}”` : ''} at x=${p.box.x.toFixed(3)} y=${p.box.y.toFixed(3)} w=${p.box.w.toFixed(3)} h=${p.box.h.toFixed(3)}`).join('\n');

// ---------- [model_2 assign] r4 + r5 + r6* + r7* -> r8* ----------
export async function assignLabels(framePath: string, clip: AudioClip | undefined,
  regions: Pick<Proposal, 'box' | 'detectorClass'>[], schema: string[]): Promise<string[]> {
  if (!regions.length) return [];
  const res = await callModel<{ labels: { index: number; label: string }[] }>({
    role: 'model_2',
    system: 'You assign annotation labels from a fixed label schema to detected regions of a video frame, using both the image and the audio description.',
    prompt:
      `Label schema (choose exactly one per region): ${schema.map((s) => `“${s}”`).join(', ')}.\n` +
      `${describeAudio(clip)}\n` +
      `Detected regions (normalised boxes):\n${listRegions(regions)}\n` +
      `Use the audio to decide audio-dependent labels (e.g. whether a visible person is speaking). Return one label for every region index.`,
    schema: {
      type: 'object',
      properties: {
        labels: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, label: { type: 'string', enum: schema } }, required: ['index', 'label'] } },
      },
      required: ['labels'],
    },
    imagePaths: [framePath],
  });
  // enforce the fixed set where r8 is produced
  const fallback = schema.includes('other object') ? 'other object' : schema[schema.length - 1];
  return regions.map((_, i) => {
    const l = res.labels?.find((x) => x.index === i)?.label;
    return l && schema.includes(l) ? l : fallback;
  });
}

// ---------- [model_3 evaluate] r4 + r5 + r6* + r7* + r8* -> r9* ----------
export async function scoreProposals(framePath: string, clip: AudioClip | undefined,
  regions: Pick<Proposal, 'box' | 'detectorClass' | 'label'>[], weights: ScorerWeights): Promise<{ raw: number; score: number; rationale: string }[]> {
  if (!regions.length) return [];
  const res = await callModel<{ scores: { index: number; score: number; rationale: string }[] }>({
    role: 'model_3',
    system: 'You are a strict quality checker for video annotations. You estimate how likely each proposed annotation is correct.',
    prompt:
      `${describeAudio(clip)}\nProposed annotations:\n${listRegions(regions)}\n` +
      `For each proposal estimate the probability (0..1) that a careful human annotator would accept it as-is: ` +
      `the box tightly covers a real object of that kind and the label is right given image and audio. Give a short rationale.`,
    schema: {
      type: 'object',
      properties: {
        scores: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, score: { type: 'number' }, rationale: { type: 'string' } }, required: ['index', 'score', 'rationale'] } },
      },
      required: ['scores'],
    },
    imagePaths: [framePath],
  });
  return regions.map((r, i) => {
    const s = res.scores?.find((x) => x.index === i);
    const raw = s && isFinite(s.score) ? Math.max(0, Math.min(1, s.score)) : 0.5;
    return { raw, score: calibrate(raw, r.label, weights), rationale: s?.rationale ?? '' };
  });
}

export function newProposalId() { return uid('prop_'); }
