// Model steps of design.json. One prompt per operation, built only from the preceding state.
import { callModel, parseJsonObject } from './model.ts';
import { OBJECT_CLASSES, isObjectClass, type ObjectBox, type ObjectClass, type Rect } from '../shared/types.ts';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export interface AssignResult {
  objectClass: ObjectClass;
  confidence: number;
  reason: string;
}

/**
 * P1 [model_1 assign]: planes + camera_feed -> object_class (label categorical).
 * Input: the frame with the selected plane outlined in magenta, plus the plane geometry.
 */
export async function assignObjectClass(input: {
  frameWithOutline: string;
  plane: { bbox: Rect; orientation: string; color: string };
}): Promise<AssignResult> {
  const { bbox, orientation, color } = input.plane;
  const prompt = [
    'You label surfaces in a photo of a physical room for a mixed-reality app.',
    'In the attached image one extracted surface region is outlined with a thick magenta rectangle.',
    `Region geometry (normalised 0..1): x=${bbox.x.toFixed(2)} y=${bbox.y.toFixed(2)} w=${bbox.w.toFixed(2)} h=${bbox.h.toFixed(2)}; estimated orientation: ${orientation}; mean colour ${color}.`,
    `Decide which physical object the outlined surface belongs to. Choose exactly one class from: ${OBJECT_CLASSES.join(', ')}.`,
    'Reply with only a JSON object: {"class": "<one class>", "confidence": <0..1>, "reason": "<max 15 words>"}',
  ].join('\n');
  const reply = await callModel(prompt, [{ dataUrl: input.frameWithOutline, name: 'frame_outlined' }]);
  const obj = parseJsonObject(reply) as Record<string, unknown>;
  const cls = typeof obj.class === 'string' ? obj.class.toLowerCase().trim() : '';
  // Enforce the fixed category set where the representation is produced.
  const objectClass: ObjectClass = isObjectClass(cls) ? cls : 'other';
  return {
    objectClass,
    confidence: clamp01(Number(obj.confidence) || 0),
    reason: String(obj.reason ?? '').slice(0, 200),
  };
}

/**
 * P3 [model_2 extract]: player_view + camera_feed + game_state + player_action -> object_boxes*.
 */
export async function extractObjectBoxes(input: {
  frame: string;
  action: { x: number; y: number };
  gameState: { turn: number; score: number };
}): Promise<ObjectBox[]> {
  const prompt = [
    'You are the object tracker of a mixed-reality game. The attached image is the current camera frame of a physical room.',
    `The player just tapped at normalised position x=${input.action.x.toFixed(3)}, y=${input.action.y.toFixed(3)} (0,0 = top-left).`,
    `Game turn ${input.gameState.turn}, score ${input.gameState.score}.`,
    'Detect the distinct physical objects and surfaces visible in the frame (furniture, boxes, hands, toys, cups, etc.), at most 12, and always include the object under the tap if there is one.',
    'Give each one a tight bounding box in normalised coordinates (x,y = top-left corner; w,h = size; all 0..1).',
    'Reply with only a JSON object: {"objects": [{"label": "<short noun>", "x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0}]}',
  ].join('\n');
  const reply = await callModel(prompt, [{ dataUrl: input.frame, name: 'frame' }]);
  const obj = parseJsonObject(reply) as { objects?: unknown };
  return validateBoxes(obj.objects);
}

/** Validation of generative output: clamp to frame, drop degenerate boxes. */
export function validateBoxes(raw: unknown): ObjectBox[] {
  if (!Array.isArray(raw)) return [];
  const out: ObjectBox[] = [];
  for (const r of raw.slice(0, 12)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const x = clamp01(Number(o.x));
    const y = clamp01(Number(o.y));
    const w = Math.min(1 - x, clamp01(Number(o.w)));
    const h = Math.min(1 - y, clamp01(Number(o.h)));
    if (![x, y, w, h].every(Number.isFinite) || w < 0.01 || h < 0.01) continue;
    out.push({ label: String(o.label ?? 'object').slice(0, 40), x, y, w, h });
  }
  return out;
}
