// model_1 (image classification, "assign") and model_2 (object detection, "extract").
// Both build a prompt only from camera_feed and validate the model's JSON before returning it.
import { writeFile, unlink, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { callModel } from './model.js';
import { SUPPORTED_CLASSES } from '../public/js/shared/library.js';

const CLASS_LIST = SUPPORTED_CLASSES.join(', ');

async function withImageFile(dataUrl, fn) {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/s.exec(dataUrl || '');
  if (!m) throw Object.assign(new Error('image must be a base64 data URL'), { status: 400 });
  const dir = join(tmpdir(), 'system-x-frames');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${randomUUID()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
  await writeFile(path, Buffer.from(m[2], 'base64'));
  try { return await fn(path); } finally { unlink(path).catch(() => {}); }
}

export const CLASSIFY_PROMPT = `You are an image classifier in an AR app that maps virtual objects onto physical furniture and household objects.
Look at the camera frame and decide which single physical object is most prominent near the centre of the frame.
Choose exactly one class from this fixed list: ${CLASS_LIST}.
If none of these is clearly visible, answer "none".
Reply with only a JSON object, no prose:
{"object_class": "<one class or none>", "confidence": <number 0..1>, "alternatives": ["<other plausible classes from the list>"]}`;

/** camera_feed_1 -> object_class_1 (validated categorical). */
export function validateClassification(raw) {
  const cls = String(raw?.object_class ?? '').toLowerCase().trim().replace(/\s+/g, '_');
  const object_class = SUPPORTED_CLASSES.includes(cls) ? cls : 'none';
  let confidence = Number(raw?.confidence);
  if (!Number.isFinite(confidence)) confidence = 0.5;
  confidence = Math.max(0, Math.min(1, confidence));
  const alternatives = Array.isArray(raw?.alternatives)
    ? [...new Set(raw.alternatives.map((a) => String(a).toLowerCase().trim().replace(/\s+/g, '_')))].filter((a) => SUPPORTED_CLASSES.includes(a) && a !== object_class).slice(0, 3)
    : [];
  return { object_class, confidence: object_class === 'none' ? 0 : confidence, alternatives };
}

export async function classifyImage(dataUrl) {
  return withImageFile(dataUrl, async (imagePath) => validateClassification(await callModel({ prompt: CLASSIFY_PROMPT, imagePath })));
}

export const DETECT_PROMPT = `You are an object detector for a VR game that uses physical furniture as passive haptic props.
Detect every visible physical object in the camera frame that belongs to this fixed list: ${CLASS_LIST}.
For each, give an axis-aligned bounding box in normalized image coordinates (0..1), origin top-left:
x = left edge, y = top edge, w = width, h = height. The box must include where the object touches the floor.
Reply with only a JSON object, no prose:
{"boxes": [{"label": "<class>", "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.4, "confidence": 0.8}]}
Return {"boxes": []} if nothing from the list is visible.`;

/** camera_feed_1 -> object_boxes_1* (validated boxes). */
export function validateDetections(raw) {
  const out = [];
  for (const b of Array.isArray(raw?.boxes) ? raw.boxes : []) {
    const label = String(b?.label ?? '').toLowerCase().trim().replace(/\s+/g, '_');
    if (!SUPPORTED_CLASSES.includes(label)) continue;
    let [x, y, w, h] = [b.x, b.y, b.w, b.h].map(Number);
    if (![x, y, w, h].every(Number.isFinite)) continue;
    x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y));
    w = Math.max(0, Math.min(1 - x, w)); h = Math.max(0, Math.min(1 - y, h));
    if (w < 0.01 || h < 0.01) continue;
    const c = Number(b.confidence);
    out.push({ label, x, y, w, h, confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0.5 });
  }
  return out.slice(0, 20);
}

export async function detectObjects(dataUrl) {
  return withImageFile(dataUrl, async (imagePath) => validateDetections(await callModel({ prompt: DETECT_PROMPT, imagePath })));
}
