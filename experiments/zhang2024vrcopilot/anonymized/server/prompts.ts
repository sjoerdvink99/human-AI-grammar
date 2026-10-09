// One prompt + output schema per model operation. Prompts are built only from the representations
// in the state preceding each step.
import { LABELS, SCENE_H, SCENE_W, type ExtractKind, type LayoutRequest, type ObjectRequest, type RegionInstruction, type SceneRequest, type Rect } from '../shared/types.ts';

const shapeSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['rect', 'circle', 'ellipse', 'polygon', 'path', 'line'] },
    fill: { type: 'string' }, stroke: { type: 'string' }, strokeWidth: { type: 'number' }, opacity: { type: 'number' },
    x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, rx: { type: 'number' },
    cx: { type: 'number' }, cy: { type: 'number' }, r: { type: 'number' }, ry: { type: 'number' },
    points: { type: 'array', items: { type: 'number' } }, d: { type: 'string' },
    x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' },
  },
  required: ['type', 'fill'],
};

const SHAPE_GUIDE = `Draw each object with 4–25 primitives inside a local 100×100 box (origin top-left, y down).
Primitive fields: rect {x,y,w,h,rx?}, circle {cx,cy,r}, ellipse {cx,cy,rx,ry}, polygon {points:[x1,y1,x2,y2,...]},
path {d: SVG path data using only M L H V C S Q T A Z and numbers}, line {x1,y1,x2,y2,stroke}.
Every primitive has fill (hex color like #3a7bd5 or "none"), optional stroke, strokeWidth, opacity.
Primitives are painted in order (later on top). Fill the box well; the box is stretched to the object's bounds.`;

// ---------- model_2 extract ----------

const extractSchemas: Record<ExtractKind, object> = {
  object: {
    type: 'object',
    properties: {
      subject: { type: 'string', description: 'the thing to draw, e.g. "red bicycle" -> "bicycle"' },
      attributes: { type: 'array', items: { type: 'string' } },
      style: { type: 'string' },
      count: { type: 'integer', minimum: 1, maximum: 6, description: 'number of alternative candidates; default 4' },
    },
    required: ['subject', 'attributes', 'style', 'count'],
  },
  scene: {
    type: 'object',
    properties: { theme: { type: 'string' }, elements: { type: 'array', items: { type: 'string' } }, style: { type: 'string' } },
    required: ['theme', 'elements', 'style'],
  },
  layout: {
    type: 'object',
    properties: { theme: { type: 'string' }, elements: { type: 'array', items: { type: 'string' } } },
    required: ['theme', 'elements'],
  },
  region: {
    type: 'object',
    properties: { label: { type: 'string', enum: [...LABELS] }, description: { type: 'string' } },
    required: ['label', 'description'],
  },
};

const extractTask: Record<ExtractKind, string> = {
  object: 'The user wants ONE kind of object drawn into a region of a canvas. Extract the subject, its visual attributes (colors, size, mood, details), a drawing style (default "flat"), and how many alternative candidates to offer (default 4, max 6).',
  scene: 'The user wants a whole scene composed on the canvas. Extract the scene theme, the list of elements that should appear (each a short noun phrase, include implied background elements), and a drawing style (default "flat").',
  layout: 'The user wants a rough semantic layout of a scene: labelled regions to be refined later. Extract the theme and the list of elements/regions it should contain (short noun phrases, include background such as sky or ground).',
  region: `The user has drawn a region on a layout and says what it should be. Choose the single best label from: ${LABELS.join(', ')}. Use "object" if none fits. Also give a short visual description.`,
};

export function extractPrompt(kind: ExtractKind, transcript: string, context: string): { prompt: string; schema: object } {
  return {
    prompt: `${extractTask[kind]}\n${context ? `Context: ${context}\n` : ''}Spoken request (transcribed): """${transcript}"""`,
    schema: extractSchemas[kind],
  };
}

// ---------- model_3 generate ----------

export function generateObjectPrompt(req: ObjectRequest, region: Rect | null) {
  const aspect = region ? `The target region is ${Math.round(region.w)}×${Math.round(region.h)} (aspect ${(region.w / region.h).toFixed(2)}); design for that aspect.` : '';
  return {
    prompt: `Design ${req.count} clearly different candidate drawings for: ${req.subject}.
Attributes: ${req.attributes.join(', ') || '(none)'}. Style: ${req.style}. ${aspect}
Vary composition, palette or pose between candidates. Transparent background (do not paint a full-box background).
${SHAPE_GUIDE}`,
    schema: {
      type: 'object',
      properties: {
        candidates: {
          type: 'array',
          items: { type: 'object', properties: { name: { type: 'string' }, category: { type: 'string' }, shapes: { type: 'array', items: shapeSchema } }, required: ['name', 'category', 'shapes'] },
        },
      },
      required: ['candidates'],
    },
  };
}

const sceneObjectSchema = {
  type: 'object',
  properties: {
    name: { type: 'string' }, category: { type: 'string' },
    x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
    regionId: { type: 'string' },
    shapes: { type: 'array', items: shapeSchema },
  },
  required: ['name', 'category', 'x', 'y', 'w', 'h', 'shapes'],
};

export function generateScenePrompt(req: SceneRequest) {
  return {
    prompt: `Compose a scene on a ${SCENE_W}×${SCENE_H} canvas (origin top-left, y down).
Theme: ${req.theme}. Elements: ${req.elements.join(', ') || '(choose fitting ones)'}. Style: ${req.style}.
Return 4–14 objects, background first (e.g. sky, ground as large objects), foreground last. Each object has a name, a category, a bounding box x,y,w,h in canvas units, and its drawing.
${SHAPE_GUIDE}`,
    schema: { type: 'object', properties: { objects: { type: 'array', items: sceneObjectSchema } }, required: ['objects'] },
  };
}

export function generateLayoutPrompt(req: LayoutRequest) {
  return {
    prompt: `Lay out a scene on a ${SCENE_W}×${SCENE_H} canvas (origin top-left, y down) as labelled rectangular regions.
Theme: ${req.theme}. Elements: ${req.elements.join(', ') || '(choose fitting ones)'}.
Each region has a label from this fixed set: ${LABELS.join(', ')}; a bounding box x,y,w,h; and a short visual description.
Return 3–12 regions, background regions first. Regions may overlap (later ones are in front).`,
    schema: {
      type: 'object',
      properties: {
        regions: {
          type: 'array',
          items: { type: 'object', properties: { label: { type: 'string', enum: [...LABELS] }, description: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['label', 'description', 'x', 'y', 'w', 'h'] },
        },
      },
      required: ['regions'],
    },
  };
}

export function generateRegionsPrompt(instructions: RegionInstruction[]) {
  const list = instructions.map((r) => `- regionId ${r.regionId}: ${r.label}${r.description ? ` (${r.description})` : ''}, box x=${Math.round(r.x)} y=${Math.round(r.y)} w=${Math.round(r.w)} h=${Math.round(r.h)}, style ${r.style}`).join('\n');
  return {
    prompt: `Render each region of a ${SCENE_W}×${SCENE_H} scene layout as one drawn object, in the same order.
Keep each object's box exactly equal to its region's box and copy its regionId. Keep palettes coherent across regions for the given style
(flat = clean saturated colors; pastel = soft light colors; night = dark blues with lit accents; monochrome = grayscale; retro = muted 70s palette).
Regions:\n${list}
${SHAPE_GUIDE}`,
    schema: { type: 'object', properties: { objects: { type: 'array', items: sceneObjectSchema } }, required: ['objects'] },
  };
}
