// Model steps of process 2. Each has its own system prompt (distinct roles model_1 / model_2).
import { callModel } from './llm.ts';
import { sanitizeSvg } from './svg.ts';
import { Model3DSchema, SHAPES, type Model3D, type SvgImage } from '../shared/types.ts';

// ---------------------------------------------------------------- model_1

const MODEL1_SYSTEM = `You are an illustrator that draws objects as clean SVG images.
Rules:
- Output one standalone SVG with viewBox="0 0 512 512" and xmlns.
- Put everything that is NOT the object (backdrop, floor, shadow, sky) inside <g id="background">.
- Put the object itself inside <g id="object">. The object must be one single physical object, fully visible, centred, filling about 70% of the canvas.
- Use flat fills with simple shading; no text, no <image>, no scripts, no external references, no filters.
- Keep it under 8 KB.`;

const MODEL1_VARIATIONS = [
  'Interpret the request in its most typical, classic form.',
  'Give it a modern, minimal design.',
  'Make it a playful, characterful variant with a distinct colour scheme.',
  'Give it a rustic or vintage take.',
];

const MODEL1_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short name of the drawn object, 1-4 words' },
    svg: { type: 'string', description: 'The complete SVG document' },
  },
  required: ['title', 'svg'],
  additionalProperties: false,
};

/**
 * [model_1 generate]~ : r5 prompt (+ r4 scene context inside the prompt) -> one item of r6*.
 * The client calls this once per candidate slot so candidates appear as they finish.
 */
export async function model1Generate(prompt: string, variant: number): Promise<SvgImage> {
  const variation = MODEL1_VARIATIONS[variant % MODEL1_VARIATIONS.length];
  let lastProblem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel<{ title: string; svg: string }>({
      system: MODEL1_SYSTEM,
      prompt: `${prompt}\n\nVariation: ${variation}${lastProblem ? `\nYour previous attempt was invalid: ${lastProblem}. Fix it.` : ''}`,
      schema: MODEL1_SCHEMA,
    });
    const check = sanitizeSvg(out.svg ?? '');
    if (check.ok) {
      return { id: `cand-${Date.now().toString(36)}-${variant}`, title: (out.title || 'Object').slice(0, 40), svg: check.svg };
    }
    lastProblem = check.problems.join(', ');
  }
  throw new Error(`Generated image failed validation: ${lastProblem}`);
}

// ---------------------------------------------------------------- model_2

const MODEL2_SYSTEM = `You convert a 2D picture of a single object into a 3D model built from primitive shapes.
Coordinate system: metres, y is up, the object's origin is the centre of its footprint on the floor (so the lowest part touches y=0). The front of the object faces +z.
Available shapes: ${SHAPES.join(', ')}.
For each part give: shape, position (centre, [x,y,z]), rotation (Euler degrees [x,y,z]), size (full extents [x,y,z]; for sphere the diameters; for cylinder/cone [diameter,height,diameter]; for torus [outer diameter, tube thickness, outer diameter], torus lies in the x-y plane before rotation), color (#rrggbb taken from the picture).
Use realistic real-world dimensions. Use between 3 and 40 parts. Reproduce the silhouette, proportions and colours of the picture.`;

const vec3Schema = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
const MODEL2_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    parts: {
      type: 'array',
      minItems: 1,
      maxItems: 48,
      items: {
        type: 'object',
        properties: {
          shape: { type: 'string', enum: [...SHAPES] },
          position: vec3Schema,
          rotation: vec3Schema,
          size: vec3Schema,
          color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        },
        required: ['shape', 'position', 'rotation', 'size', 'color'],
        additionalProperties: false,
      },
    },
  },
  required: ['name', 'parts'],
  additionalProperties: false,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));

/** Enforce physical plausibility: sizes 1 cm–6 m, parts within a 6 m box, resting on the floor. */
export function normalizeModel(m: Model3D): Model3D {
  const parts = m.parts.map((p) => ({
    ...p,
    position: p.position.map((v) => clamp(v, -3, 6)) as [number, number, number],
    rotation: p.rotation.map((v) => clamp(v, -360, 360)) as [number, number, number],
    size: p.size.map((v) => clamp(Math.abs(v), 0.01, 6)) as [number, number, number],
  }));
  const minY = Math.min(...parts.map((p) => p.position[1] - p.size[1] / 2));
  for (const p of parts) p.position[1] -= minY;
  return { name: m.name.slice(0, 60) || 'Object', parts };
}

/** [model_2 generate]~ : r7_2 processed image (+ r4 scene context) -> r8 3D object. */
export async function model2Generate(svg: string, title: string, sceneContext: string): Promise<Model3D> {
  let lastProblem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel<unknown>({
      system: MODEL2_SYSTEM,
      prompt: `Picture of "${title}" (SVG source, background already removed):\n${svg}\n\nContext: ${sceneContext} Size the object so it fits this room.${lastProblem ? `\nPrevious attempt was invalid: ${lastProblem}` : ''}`,
      schema: MODEL2_SCHEMA,
    });
    const parsed = Model3DSchema.safeParse(raw);
    if (parsed.success) return normalizeModel(parsed.data);
    lastProblem = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  }
  throw new Error(`Generated 3D model failed validation: ${lastProblem}`);
}
