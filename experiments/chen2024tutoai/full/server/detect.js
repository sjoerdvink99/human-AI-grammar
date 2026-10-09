// model_3 (open-vocabulary object detection), realised with a vision-capable
// model through callModel(). P2.2 [model_3 extract]: object_frames -> object_regions_1
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { callModel } from './model.js';

const SCHEMA = {
  type: 'object',
  properties: {
    detections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          frame: { type: 'integer' },
          object: { type: 'string' },
          found: { type: 'boolean' },
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' },
          score: { type: 'number' },
        },
        required: ['frame', 'object', 'found'],
      },
    },
  },
  required: ['detections'],
};

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));

export function validateBox(d) {
  if (!d || !d.found) return null;
  let x = clamp01(d.x), y = clamp01(d.y);
  let w = clamp01(d.w), h = clamp01(d.h);
  // accept percentages
  if ([d.x, d.y, d.w, d.h].some((v) => Number(v) > 1.5)) {
    x = clamp01(d.x / 100); y = clamp01(d.y / 100); w = clamp01(d.w / 100); h = clamp01(d.h / 100);
  }
  w = Math.min(w, 1 - x);
  h = Math.min(h, 1 - y);
  if (w < 0.01 || h < 0.01) return null;
  return { x, y, w, h, score: d.score == null ? null : clamp01(d.score) };
}

/**
 * @param {{frames: {id: string, dataUrl: string, objects: string[]}[]}} input
 * @returns {Promise<Record<string, Record<string, {x,y,w,h,score}|null>>>} frameId -> object -> box
 */
export async function detectObjects({ frames }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'sysx-frames-'));
  try {
    const files = [];
    for (let i = 0; i < frames.length; i++) {
      const b64 = String(frames[i].dataUrl).split(',')[1] || '';
      const ext = frames[i].dataUrl.startsWith('data:image/png') ? 'png' : 'jpg';
      const file = path.join(dir, `frame_${i}.${ext}`);
      await writeFile(file, Buffer.from(b64, 'base64'));
      files.push(file);
    }
    const listing = frames
      .map((f, i) => `Frame ${i}: ${files[i]}\n  objects to locate: ${f.objects.map((o) => JSON.stringify(o)).join(', ')}`)
      .join('\n');
    const prompt = `You are an open-vocabulary object detector. Use the Read tool to look at each image file below. For every listed object in every frame, report whether it is visible and, if so, its tightest bounding box in normalised image coordinates: x,y = top-left corner, w,h = width and height, all as fractions of the image width/height in [0,1]. Give a confidence score in [0,1]. If an object appears several times, box the most prominent instance. If it is not visible, set found=false.

${listing}

Return one detection entry per (frame, object) pair, using the frame index as "frame".`;
    const out = await callModel({ prompt, schema: SCHEMA, imageDirs: [dir] });
    /** @type {Record<string, Record<string, any>>} */
    const result = {};
    frames.forEach((f) => {
      result[f.id] = Object.fromEntries(f.objects.map((o) => [o, null]));
    });
    for (const d of out.detections || []) {
      const f = frames[d.frame];
      if (!f) continue;
      const name = String(d.object || '').trim().toLowerCase();
      const key = f.objects.find((o) => o.toLowerCase() === name);
      if (!key) continue;
      result[f.id][key] = validateBox(d);
    }
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
