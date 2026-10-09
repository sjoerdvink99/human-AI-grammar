// Deterministic tool steps shared by client and server.
import { describeScene, type Category, type Model3D, type Scene, type SceneObject } from './types.ts';

/**
 * [tool_1 compose] (process 2): r2 utterance + r3 category + r4 scene -> r5 image-generation prompt.
 */
export function tool1Compose(utterance: string, category: Category, scene: Scene): string {
  const request = utterance.trim().replace(/\s+/g, ' ');
  return [
    `Object request: "${request}".`,
    `Category: ${category}.`,
    `Draw a single ${category === 'other' ? 'object' : category + ' object'} matching the request, seen from a three-quarter front view, centred, on a plain background.`,
    describeScene(scene),
  ].join('\n');
}

const STOPWORDS = new Set(
  'a an the i want need please add put place me some to of in on at with and or for my could would you can like get give make create show find this that there here it is be new let us lets'.split(
    ' ',
  ),
);

/** Keywords extracted from an utterance, shared by the query composer and the library search. */
export function keywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

/**
 * [tool_1 compose] (process 3): r2 utterance + r3 category + r4 scene -> r10 library query.
 * Format: "category: <c> | terms: <k1> <k2> ..."
 */
export function tool1ComposeQuery(utterance: string, category: Category, _scene: Scene): string {
  const terms = keywords(utterance);
  return `category: ${category} | terms: ${terms.join(' ')}`;
}

export function parseQuery(query: string): { category: Category | null; terms: string[] } {
  const m = /category:\s*([a-z]+)\s*\|\s*terms:\s*(.*)$/.exec(query.trim());
  if (!m) return { category: null, terms: keywords(query) };
  return { category: m[1] as Category, terms: keywords(m[2]) };
}

/** Horizontal footprint radius of a model (metres). */
export function footprint(model: Model3D): number {
  let r = 0.2;
  for (const p of model.parts) {
    const ext = Math.max(p.size[0], p.size[2]) / 2;
    r = Math.max(r, Math.hypot(p.position[0], p.position[2]) + ext);
  }
  return r;
}

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

/**
 * [tool_3 compose]: r8/r13 object + r4 scene -> r9_1/r14_1 scene with the object placed
 * at the free floor spot nearest the room centre.
 */
export function tool3Compose(
  scene: Scene,
  model: Model3D,
  meta: { source: SceneObject['source']; category: Category },
): { scene: Scene; placed: SceneObject } {
  const r = footprint(model);
  const free = (x: number, z: number) =>
    Math.abs(x) + r <= 5 &&
    Math.abs(z) + r <= 5 &&
    scene.objects.every(
      (o) =>
        Math.hypot(o.position[0] - x, o.position[2] - z) >= r + footprint(o.model) * o.scale + 0.1,
    );
  let pos: [number, number, number] = [0, 0, 0];
  search: for (let ring = 0; ring <= 20; ring++) {
    const d = ring * 0.5;
    const steps = Math.max(1, ring * 8);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = Math.round(d * Math.sin(a) * 10) / 10;
      const z = Math.round(d * Math.cos(a) * 10) / 10;
      if (free(x, z)) {
        pos = [x, 0, z];
        break search;
      }
    }
  }
  const placed: SceneObject = {
    id: newId('obj'),
    model,
    source: meta.source,
    category: meta.category,
    position: pos,
    rotationY: 0,
    scale: 1,
  };
  return { scene: { objects: [...scene.objects, placed] }, placed };
}
