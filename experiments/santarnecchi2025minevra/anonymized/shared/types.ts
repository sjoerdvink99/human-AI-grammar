import { z } from 'zod';

/** r3 — artifact categorical: object category, one value from a fixed set. */
export const CATEGORIES = [
  'furniture',
  'plant',
  'lighting',
  'decoration',
  'appliance',
  'animal',
  'vehicle',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const SHAPES = ['box', 'sphere', 'cylinder', 'cone', 'torus'] as const;

const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** One primitive part of a 3D object. Units are metres; the object's origin sits at floor level. */
export const PartSchema = z.object({
  shape: z.enum(SHAPES),
  /** Centre of the part, relative to the object origin (y up). */
  position: vec3,
  /** Euler rotation in degrees. */
  rotation: vec3,
  /** Full extent along x, y, z (box: width/height/depth; sphere: diameters; cylinder/cone: diameter, height, diameter; torus: outer diameter, tube thickness, outer diameter). */
  size: vec3,
  color: hexColor,
});
export type Part = z.infer<typeof PartSchema>;

/** r8 / r13 — artifact spatial: a single 3D object made of primitive parts. */
export const Model3DSchema = z.object({
  name: z.string().min(1).max(60),
  parts: z.array(PartSchema).min(1).max(48),
});
export type Model3D = z.infer<typeof Model3DSchema>;

/** One object placed in the scene. */
export interface SceneObject {
  id: string;
  model: Model3D;
  source: 'generated' | 'library';
  category: Category;
  position: [number, number, number];
  rotationY: number; // degrees
  scale: number;
}

/** r4 / r9 / r14 — artifact spatial: the 3D scene being built. */
export interface Scene {
  objects: SceneObject[];
}

/** r6 / r7 — artifact visual: an SVG image. */
export interface SvgImage {
  id: string;
  title: string;
  svg: string;
}

/** A library entry as returned by search (r11 items carry this plus a rendered thumbnail). */
export interface LibraryHit {
  id: string;
  name: string;
  category: Category;
  tags: string[];
  score: number;
  model: Model3D; // used to render the thumbnail
}

/** Short text description of the scene, used to give models the scene context (r4 in the same state). */
export function describeScene(scene: Scene): string {
  if (scene.objects.length === 0) return 'The scene is an empty room (10 m × 10 m floor).';
  const items = scene.objects.map(
    (o) =>
      `${o.model.name} (${o.category}) at x=${o.position[0].toFixed(1)} z=${o.position[2].toFixed(1)}`,
  );
  return `The scene is a 10 m × 10 m room containing: ${items.join('; ')}.`;
}
