// tool_8 — preset and previously generated 3D asset library.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import type { Asset, ActionPlan, MeshPart } from '../shared/types.js';
import { assetSize } from '../shared/mesh.js';
import { DATA } from './paths.js';

const P = (shape: MeshPart['shape'], size: number[], position: number[], color: string, rotation?: number[]): MeshPart =>
  ({ shape, size: size as MeshPart['size'], position: position as MeshPart['position'], color, rotation: rotation as MeshPart['rotation'] });

const PRESET_PARTS: Record<string, { description: string; parts: MeshPart[] }> = {
  'park bench': {
    description: 'wooden slatted park bench with metal legs',
    parts: [
      P('box', [1.8, 0.06, 0.5], [0, 0.45, 0], '#9a6b3f'),
      P('box', [1.8, 0.4, 0.05], [0, 0.72, -0.24], '#9a6b3f', [-0.15, 0, 0]),
      ...[-0.8, 0.8].flatMap((x) => [P('box', [0.06, 0.45, 0.45], [x, 0.225, 0], '#333333')]),
    ],
  },
  'street lamp': {
    description: 'tall black street lamp with a warm globe',
    parts: [P('cylinder', [0.12, 3.2, 0.12], [0, 1.6, 0], '#222222'), P('sphere', [0.4, 0.4, 0.4], [0, 3.4, 0], '#ffe9a8'), P('cylinder', [0.35, 0.1, 0.35], [0, 0.05, 0], '#222222')],
  },
  'potted plant': {
    description: 'terracotta pot with a round shrub',
    parts: [P('cylinder', [0.6, 0.55, 0.6], [0, 0.275, 0], '#c0663e'), P('sphere', [0.9, 0.8, 0.9], [0, 0.9, 0], '#3f8f43')],
  },
  'picnic table': {
    description: 'wooden picnic table with two attached benches',
    parts: [
      P('box', [1.8, 0.06, 0.8], [0, 0.75, 0], '#a87445'),
      P('box', [1.8, 0.05, 0.3], [0, 0.45, 0.6], '#a87445'), P('box', [1.8, 0.05, 0.3], [0, 0.45, -0.6], '#a87445'),
      ...[-0.75, 0.75].map((x) => P('box', [0.08, 0.75, 1.5], [x, 0.375, 0], '#7a5230')),
    ],
  },
  'market umbrella': {
    description: 'red and white patio umbrella',
    parts: [P('cylinder', [0.06, 2.3, 0.06], [0, 1.15, 0], '#dddddd'), P('cone', [2.6, 0.6, 2.6], [0, 2.4, 0], '#d6403a'), P('cylinder', [0.5, 0.08, 0.5], [0, 0.04, 0], '#555555')],
  },
  'abstract sculpture': {
    description: 'stacked abstract sculpture with a torus on a plinth',
    parts: [P('box', [0.8, 0.6, 0.8], [0, 0.3, 0], '#cfcfcf'), P('torus', [1.0, 0.18, 1.0], [0, 1.15, 0], '#2b6cb0', [Math.PI / 2, 0, 0]), P('sphere', [0.35, 0.35, 0.35], [0, 1.15, 0], '#f2b632')],
  },
  'bicycle rack': {
    description: 'row of three steel hoop bike stands',
    parts: [-0.6, 0, 0.6].map((x) => P('torus', [0.7, 0.05, 0.7], [x, 0.35, 0], '#8d99a6', [0, Math.PI / 2, 0])),
  },
  'info kiosk': {
    description: 'small information kiosk with a sign board',
    parts: [P('box', [0.9, 1.6, 0.3], [0, 0.8, 0], '#2f4858'), P('box', [0.8, 0.9, 0.02], [0, 1.15, 0.16], '#f6f1e3'), P('box', [1.1, 0.08, 0.5], [0, 1.64, 0], '#2f4858')],
  },
};

export const PRESETS: Asset[] = Object.entries(PRESET_PARTS).map(([name, v]) => ({
  id: `preset_${name.replace(/\s+/g, '_')}`,
  name,
  description: v.description,
  source: 'preset',
  parts: v.parts,
  size: assetSize(v.parts),
}));

const GEN_DIR = `${DATA}/assets`;

export function saveGenerated(a: Asset) {
  mkdirSync(GEN_DIR, { recursive: true });
  writeFileSync(`${GEN_DIR}/${a.id}.json`, JSON.stringify(a, null, 2));
}

export function generatedAssets(): Asset[] {
  if (!existsSync(GEN_DIR)) return [];
  return readdirSync(GEN_DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(`${GEN_DIR}/${f}`, 'utf8')) as Asset)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** [tool_8 execute] → preset_models: everything that can be placed, presets first. */
export function listLibrary(): Asset[] { return [...PRESETS, ...generatedAssets()]; }

export function getAsset(id: string): Asset | undefined { return listLibrary().find((a) => a.id === id); }

/** [tool_8 match] existing_asset_plan → retrieved_mesh. Exact id first, then best word overlap with name/description. */
export function matchAsset(plan: ActionPlan): Asset | undefined {
  const lib = listLibrary();
  if (plan.library_asset_id) { const a = lib.find((x) => x.id === plan.library_asset_id); if (a) return a; }
  const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const q = words(plan.object_description);
  let best: Asset | undefined, score = 0;
  for (const a of lib) {
    const w = words(`${a.name} ${a.description}`);
    let s = 0; q.forEach((x) => { if (w.has(x)) s++; });
    if (s > score) { score = s; best = a; }
  }
  return best;
}
