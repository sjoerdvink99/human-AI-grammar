// model_2 generate~ — image-to-3D reconstruction. image_2 → generated_model_1.
// Substitution: Claude reads the background-free SVG and reconstructs the object as a
// composition of coloured 3D primitives (validated against PrimitiveModelSchema).
import { callModel } from './model.ts';
import { PrimitiveModelSchema, type CandidateImage, type PrimitiveModel } from '../shared/types.ts';

const SYSTEM = `You are an image-to-3D reconstruction model. You receive an SVG image of a single object on a
transparent background and reconstruct that object in 3D as a set of primitives.
Coordinate system: y is up, the object's base rests on y=0, centered on x=0,z=0; +z faces the viewer.
Units are arbitrary but consistent; the result is rescaled to heightMeters.
Shapes and the meaning of size [sx, sy, sz]:
 - box: width, height, depth
 - sphere: diameters along x, y, z (ellipsoid)
 - cylinder: diameter x, height, diameter z (axis along y)
 - cone: base diameter x, height, base diameter z (apex at +y)
 - capsule: diameter x, total height, diameter z (axis along y)
 - torus: ring outer diameter, tube diameter, (ignored); the ring lies in the x-y plane
position is the center of the primitive. rotation is Euler XYZ in degrees.
Reproduce the silhouette, proportions, parts and colours visible in the image, inferring hidden sides plausibly.
Use 4-60 parts. heightMeters is the realistic real-world height of this kind of object.`;

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'short name of the object, e.g. "red armchair"' },
    heightMeters: { type: 'number' },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          shape: { type: 'string', enum: ['box', 'sphere', 'cylinder', 'cone', 'torus', 'capsule'] },
          position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
          rotation: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
          size: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
          color: { type: 'string', description: '#rrggbb' },
          metalness: { type: 'number' },
          roughness: { type: 'number' },
        },
        required: ['shape', 'position', 'size', 'color'],
      },
    },
  },
  required: ['name', 'heightMeters', 'parts'],
};

export async function generateModel(image2: CandidateImage): Promise<PrimitiveModel> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel({
      role: 'model_2',
      system: SYSTEM,
      prompt: `Reconstruct this object in 3D.\n\n${image2.svg}`,
      jsonSchema: JSON_SCHEMA,
    });
    const parsed = PrimitiveModelSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    lastError = parsed.error;
  }
  throw new Error(`model_2 output failed validation: ${String(lastError).slice(0, 300)}`);
}
