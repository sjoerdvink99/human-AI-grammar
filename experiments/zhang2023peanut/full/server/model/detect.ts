import { callModel } from './provider.js';
import { clamp01, toBox } from './validate.js';
import type { Detection } from '../../shared/types.js';

/**
 * model_1 extract: object detection.
 * In: frame_1 (image). Out: candidate_boxes_1* + object_types_1*.
 */
export async function detectObjects(framePath: string, width: number, height: number): Promise<Detection[]> {
  const raw = (await callModel({
    role: 'model_1',
    system:
      'You are an object detection model. You look at one video frame and return bounding boxes of every distinct visible object (people, animals, vehicles, instruments, devices, etc.). You do not reason about sound.',
    prompt: `Detect the objects in this video frame (${width}x${height} pixels).
Return {"objects":[{"objectType":"<short lowercase class name such as person, dog, car, guitar>","box":{"x":<left>,"y":<top>,"w":<width>,"h":<height>},"confidence":<0-1>}]}
Box values are fractions of the image width/height in [0,1], measured from the top-left corner. Return at most 8 objects, largest and most salient first. Boxes must tightly enclose each object.`,
    images: [framePath],
  })) as { objects?: unknown[] };
  const objects = Array.isArray(raw.objects) ? raw.objects : [];
  const out: Detection[] = [];
  objects.forEach((o, i) => {
    if (!o || typeof o !== 'object') return;
    const r = o as Record<string, unknown>;
    const box = toBox(r.box);
    const objectType = typeof r.objectType === 'string' ? r.objectType.trim().toLowerCase() : '';
    if (!box || !objectType) return;
    out.push({ id: `d${i}`, box, objectType, confidence: clamp01(r.confidence, 0.5) });
  });
  return out.slice(0, 8);
}
