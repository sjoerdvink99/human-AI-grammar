// Local 3D asset library used by [tool_4 execute] in process 3.
import { keywords, parseQuery } from '../shared/tools.ts';
import type { Category, LibraryHit, Model3D, Part } from '../shared/types.ts';

type V = [number, number, number];
const P = (shape: Part['shape'], position: V, size: V, color: string, rotation: V = [0, 0, 0]): Part => ({
  shape,
  position,
  size,
  color,
  rotation,
});
const box = (p: V, s: V, c: string, r?: V) => P('box', p, s, c, r);
const cyl = (p: V, s: V, c: string, r?: V) => P('cylinder', p, s, c, r);
const sph = (p: V, s: V, c: string) => P('sphere', p, s, c);
const cone = (p: V, s: V, c: string, r?: V) => P('cone', p, s, c, r);
const torus = (p: V, s: V, c: string, r?: V) => P('torus', p, s, c, r);

const legs4 = (w: number, d: number, h: number, t: number, c: string): Part[] =>
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz]) => box([(sx * (w - t)) / 2, h / 2, (sz * (d - t)) / 2], [t, h, t], c));

interface Asset {
  id: string;
  category: Category;
  tags: string[];
  model: Model3D;
}

const WOOD = '#a0703c';
const DARK = '#3b3b3b';

export const LIBRARY: Asset[] = [
  { id: 'chair-wood', category: 'furniture', tags: ['chair', 'seat', 'wooden', 'dining'], model: { name: 'Wooden chair', parts: [...legs4(0.45, 0.45, 0.45, 0.04, WOOD), box([0, 0.47, 0], [0.45, 0.04, 0.45], WOOD), box([0, 0.75, -0.2], [0.45, 0.5, 0.04], WOOD)] } },
  { id: 'armchair', category: 'furniture', tags: ['armchair', 'chair', 'sofa', 'seat', 'comfy', 'lounge'], model: { name: 'Armchair', parts: [box([0, 0.25, 0], [0.9, 0.3, 0.8], '#4a6fa5'), box([0, 0.65, -0.32], [0.9, 0.6, 0.16], '#4a6fa5'), box([-0.4, 0.5, 0.05], [0.12, 0.3, 0.7], '#3e5f8f'), box([0.4, 0.5, 0.05], [0.12, 0.3, 0.7], '#3e5f8f'), box([0, 0.44, 0.06], [0.66, 0.1, 0.62], '#5b82bb'), ...legs4(0.8, 0.7, 0.1, 0.05, DARK)] } },
  { id: 'sofa', category: 'furniture', tags: ['sofa', 'couch', 'settee', 'seat', 'lounge'], model: { name: 'Sofa', parts: [box([0, 0.25, 0], [2, 0.3, 0.9], '#7a5c8a'), box([0, 0.65, -0.37], [2, 0.6, 0.16], '#7a5c8a'), box([-0.94, 0.5, 0.05], [0.12, 0.3, 0.8], '#6a4c7a'), box([0.94, 0.5, 0.05], [0.12, 0.3, 0.8], '#6a4c7a'), box([-0.44, 0.44, 0.06], [0.84, 0.1, 0.7], '#8d6d9e'), box([0.44, 0.44, 0.06], [0.84, 0.1, 0.7], '#8d6d9e')] } },
  { id: 'table-dining', category: 'furniture', tags: ['table', 'dining', 'wooden', 'desk'], model: { name: 'Dining table', parts: [box([0, 0.74, 0], [1.6, 0.05, 0.9], WOOD), ...legs4(1.5, 0.8, 0.72, 0.06, '#8a5d2f')] } },
  { id: 'table-coffee-round', category: 'furniture', tags: ['table', 'coffee', 'round', 'side'], model: { name: 'Round coffee table', parts: [cyl([0, 0.42, 0], [0.8, 0.04, 0.8], '#d9c7a7'), cyl([0, 0.2, 0], [0.08, 0.4, 0.08], DARK), cyl([0, 0.01, 0], [0.4, 0.02, 0.4], DARK)] } },
  { id: 'desk', category: 'furniture', tags: ['desk', 'office', 'table', 'work', 'study'], model: { name: 'Office desk', parts: [box([0, 0.74, 0], [1.4, 0.04, 0.7], '#eeeeee'), box([-0.55, 0.36, 0], [0.4, 0.72, 0.66], '#cccccc'), box([0.68, 0.36, 0], [0.04, 0.72, 0.66], '#cccccc'), box([-0.55, 0.55, 0.335], [0.3, 0.02, 0.01], DARK)] } },
  { id: 'bookshelf', category: 'furniture', tags: ['bookshelf', 'shelf', 'books', 'bookcase', 'storage'], model: { name: 'Bookshelf', parts: [box([-0.48, 0.9, 0], [0.04, 1.8, 0.35], WOOD), box([0.48, 0.9, 0], [0.04, 1.8, 0.35], WOOD), box([0, 0.9, -0.16], [1, 1.8, 0.02], '#8a5d2f'), ...[0.02, 0.45, 0.9, 1.35, 1.78].map((y) => box([0, y, 0], [0.96, 0.03, 0.35], WOOD)), ...[0.2, 0.65, 1.1, 1.55].flatMap((y, i) => [box([-0.3, y, 0], [0.25, 0.32, 0.25], ['#bb3333', '#3366aa', '#33aa66', '#cc9933'][i]), box([0.15, y - 0.02, 0], [0.35, 0.28, 0.25], ['#555599', '#aa5555', '#55aa99', '#777777'][i])])] } },
  { id: 'bed', category: 'furniture', tags: ['bed', 'bedroom', 'sleep', 'double'], model: { name: 'Double bed', parts: [box([0, 0.2, 0], [1.6, 0.3, 2.1], WOOD), box([0, 0.45, 0.02], [1.5, 0.2, 2], '#f2f2f2'), box([0, 0.6, -1.03], [1.6, 1, 0.06], '#8a5d2f'), box([-0.4, 0.6, -0.8], [0.6, 0.12, 0.35], '#ffffff'), box([0.4, 0.6, -0.8], [0.6, 0.12, 0.35], '#ffffff'), box([0, 0.56, 0.35], [1.54, 0.04, 1.3], '#5b8fd1')] } },
  { id: 'stool', category: 'furniture', tags: ['stool', 'bar', 'seat'], model: { name: 'Bar stool', parts: [cyl([0, 0.72, 0], [0.38, 0.06, 0.38], '#c0392b'), cyl([0, 0.36, 0], [0.05, 0.7, 0.05], '#999999'), cyl([0, 0.01, 0], [0.4, 0.02, 0.4], '#999999'), torus([0, 0.3, 0], [0.34, 0.02, 0.34], '#999999', [90, 0, 0])] } },
  { id: 'plant-potted', category: 'plant', tags: ['plant', 'potted', 'houseplant', 'bush', 'green'], model: { name: 'Potted plant', parts: [cyl([0, 0.18, 0], [0.35, 0.36, 0.35], '#c0643a'), sph([0, 0.6, 0], [0.6, 0.55, 0.6], '#3d8b3d'), sph([0.15, 0.8, 0.05], [0.35, 0.35, 0.35], '#4ea64e'), sph([-0.12, 0.78, -0.08], [0.3, 0.3, 0.3], '#367a36')] } },
  { id: 'plant-tall', category: 'plant', tags: ['plant', 'tall', 'tree', 'ficus', 'indoor', 'green'], model: { name: 'Tall indoor tree', parts: [cyl([0, 0.2, 0], [0.4, 0.4, 0.4], '#eeeeee'), cyl([0, 0.8, 0], [0.06, 1, 0.06], '#6b4a2b'), sph([0, 1.5, 0], [0.8, 0.8, 0.8], '#2f7d32'), sph([0.2, 1.25, 0.1], [0.5, 0.5, 0.5], '#3b9440'), sph([-0.2, 1.75, -0.1], [0.5, 0.5, 0.5], '#2a6b2d')] } },
  { id: 'cactus', category: 'plant', tags: ['cactus', 'succulent', 'desert', 'plant'], model: { name: 'Cactus', parts: [cyl([0, 0.1, 0], [0.25, 0.2, 0.25], '#c0643a'), cyl([0, 0.5, 0], [0.16, 0.6, 0.16], '#4c8c3a'), sph([0, 0.8, 0], [0.16, 0.16, 0.16], '#4c8c3a'), cyl([0.12, 0.55, 0], [0.08, 0.2, 0.08], '#4c8c3a', [0, 0, 90]), cyl([0.18, 0.66, 0], [0.08, 0.22, 0.08], '#4c8c3a')] } },
  { id: 'tree-pine', category: 'plant', tags: ['tree', 'pine', 'christmas', 'conifer', 'outdoor'], model: { name: 'Pine tree', parts: [cyl([0, 0.3, 0], [0.2, 0.6, 0.2], '#6b4a2b'), cone([0, 1.0, 0], [1.4, 1.0, 1.4], '#1f6b3a'), cone([0, 1.6, 0], [1.1, 0.9, 1.1], '#237a42'), cone([0, 2.15, 0], [0.7, 0.8, 0.7], '#2a8a4b')] } },
  { id: 'flowers-vase', category: 'plant', tags: ['flowers', 'vase', 'bouquet', 'roses', 'tulips'], model: { name: 'Vase of flowers', parts: [cyl([0, 0.15, 0], [0.16, 0.3, 0.16], '#5d8fbf'), cyl([0, 0.4, 0], [0.02, 0.25, 0.02], '#3a7d3a'), sph([0, 0.55, 0], [0.12, 0.12, 0.12], '#e0405a'), sph([0.08, 0.5, 0.03], [0.1, 0.1, 0.1], '#f2c12e'), sph([-0.07, 0.52, -0.02], [0.1, 0.1, 0.1], '#c04de0')] } },
  { id: 'lamp-floor', category: 'lighting', tags: ['lamp', 'floor', 'standing', 'light'], model: { name: 'Floor lamp', parts: [cyl([0, 0.02, 0], [0.35, 0.04, 0.35], DARK), cyl([0, 0.8, 0], [0.03, 1.55, 0.03], DARK), cone([0, 1.6, 0], [0.45, 0.35, 0.45], '#f5e6c8')] } },
  { id: 'lamp-desk', category: 'lighting', tags: ['lamp', 'desk', 'table', 'reading', 'light'], model: { name: 'Desk lamp', parts: [cyl([0, 0.015, 0], [0.18, 0.03, 0.18], '#2c3e50'), cyl([0, 0.2, 0], [0.025, 0.35, 0.025], '#2c3e50', [0, 0, 15]), cone([0.06, 0.4, 0], [0.18, 0.14, 0.18], '#e67e22', [0, 0, 160])] } },
  { id: 'chandelier', category: 'lighting', tags: ['chandelier', 'ceiling', 'pendant', 'light', 'candles'], model: { name: 'Chandelier', parts: [cyl([0, 2.2, 0], [0.02, 0.6, 0.02], '#b8962e'), torus([0, 1.9, 0], [0.7, 0.04, 0.7], '#b8962e', [90, 0, 0]), ...[0, 60, 120, 180, 240, 300].map((a) => cyl([0.35 * Math.cos((a * Math.PI) / 180), 1.98, 0.35 * Math.sin((a * Math.PI) / 180)], [0.04, 0.14, 0.04], '#fff8e0'))] } },
  { id: 'rug', category: 'decoration', tags: ['rug', 'carpet', 'mat', 'floor'], model: { name: 'Rug', parts: [box([0, 0.005, 0], [2, 0.01, 1.4], '#a33b3b'), box([0, 0.012, 0], [1.6, 0.005, 1.0], '#d9b36c')] } },
  { id: 'globe', category: 'decoration', tags: ['globe', 'world', 'earth', 'map'], model: { name: 'Globe', parts: [cyl([0, 0.02, 0], [0.2, 0.04, 0.2], WOOD), cyl([0, 0.12, 0], [0.03, 0.16, 0.03], WOOD), sph([0, 0.35, 0], [0.32, 0.32, 0.32], '#3c7fc1'), torus([0, 0.35, 0], [0.38, 0.015, 0.38], '#b8962e', [0, 90, 23])] } },
  { id: 'clock-grandfather', category: 'decoration', tags: ['clock', 'grandfather', 'antique', 'time'], model: { name: 'Grandfather clock', parts: [box([0, 0.9, 0], [0.5, 1.8, 0.3], '#5c3a1e'), cyl([0, 1.5, 0.16], [0.36, 0.02, 0.36], '#f5f0dc', [90, 0, 0]), box([0, 0.7, 0.16], [0.3, 0.8, 0.02], '#2b1a0c'), cyl([0, 0.55, 0.18], [0.12, 0.02, 0.12], '#d4af37', [90, 0, 0])] } },
  { id: 'fridge', category: 'appliance', tags: ['fridge', 'refrigerator', 'kitchen', 'freezer'], model: { name: 'Fridge', parts: [box([0, 0.9, 0], [0.7, 1.8, 0.7], '#e6e9ec'), box([0, 1.2, 0.351], [0.69, 0.01, 0.01], '#9aa0a6'), box([0.3, 1.45, 0.37], [0.03, 0.35, 0.03], '#9aa0a6'), box([0.3, 0.75, 0.37], [0.03, 0.5, 0.03], '#9aa0a6')] } },
  { id: 'tv', category: 'appliance', tags: ['tv', 'television', 'screen', 'monitor'], model: { name: 'TV on stand', parts: [box([0, 0.25, 0], [1.6, 0.5, 0.45], '#2f2f2f'), box([0, 0.95, 0], [1.3, 0.75, 0.05], '#111111'), box([0, 0.95, 0.03], [1.24, 0.69, 0.01], '#1d2f4a'), box([0, 0.53, 0], [0.3, 0.06, 0.2], '#111111')] } },
  { id: 'washing-machine', category: 'appliance', tags: ['washing', 'machine', 'washer', 'laundry'], model: { name: 'Washing machine', parts: [box([0, 0.43, 0], [0.6, 0.85, 0.6], '#f4f4f4'), torus([0, 0.4, 0.3], [0.4, 0.05, 0.4], '#bbbbbb'), cyl([0, 0.4, 0.3], [0.3, 0.02, 0.3], '#6c8ba3', [90, 0, 0]), box([0, 0.78, 0.301], [0.5, 0.08, 0.01], '#dddddd')] } },
  { id: 'cat', category: 'animal', tags: ['cat', 'kitten', 'pet', 'animal'], model: { name: 'Cat', parts: [sph([0, 0.15, 0], [0.22, 0.2, 0.4], '#e08a3c'), sph([0, 0.3, 0.2], [0.16, 0.15, 0.15], '#e08a3c'), cone([-0.05, 0.4, 0.2], [0.05, 0.07, 0.05], '#e08a3c'), cone([0.05, 0.4, 0.2], [0.05, 0.07, 0.05], '#e08a3c'), cyl([0, 0.25, -0.25], [0.04, 0.3, 0.04], '#e08a3c', [-40, 0, 0])] } },
  { id: 'dog', category: 'animal', tags: ['dog', 'puppy', 'pet', 'animal'], model: { name: 'Dog', parts: [box([0, 0.35, 0], [0.25, 0.25, 0.6], '#8b5a2b'), box([0, 0.5, 0.35], [0.2, 0.2, 0.22], '#8b5a2b'), box([0, 0.46, 0.5], [0.1, 0.08, 0.1], '#5a3a1a'), ...legs4(0.22, 0.5, 0.25, 0.07, '#7a4a20'), box([-0.11, 0.55, 0.32], [0.03, 0.14, 0.08], '#5a3a1a'), box([0.11, 0.55, 0.32], [0.03, 0.14, 0.08], '#5a3a1a'), cyl([0, 0.5, -0.35], [0.04, 0.22, 0.04], '#8b5a2b', [-45, 0, 0])] } },
  { id: 'bicycle', category: 'vehicle', tags: ['bicycle', 'bike', 'cycle'], model: { name: 'Bicycle', parts: [torus([0, 0.35, 0.5], [0.7, 0.04, 0.7], '#222222', [0, 90, 0]), torus([0, 0.35, -0.5], [0.7, 0.04, 0.7], '#222222', [0, 90, 0]), cyl([0, 0.55, 0], [0.04, 0.9, 0.04], '#c0392b', [90, 0, 0]), cyl([0, 0.5, -0.2], [0.04, 0.45, 0.04], '#c0392b', [20, 0, 0]), box([0, 0.78, -0.25], [0.1, 0.04, 0.22], '#111111'), cyl([0, 0.85, 0.45], [0.04, 0.5, 0.04], '#888888', [0, 0, 90])] } },
  { id: 'car', category: 'vehicle', tags: ['car', 'automobile', 'vehicle', 'toy'], model: { name: 'Car', parts: [box([0, 0.45, 0], [1.7, 0.5, 4], '#2e6fd1'), box([0, 0.9, -0.2], [1.5, 0.45, 2], '#2e6fd1'), box([0, 0.9, -0.2], [1.52, 0.35, 1.8], '#a8d0f0'), ...[[-0.8, 1.3], [0.8, 1.3], [-0.8, -1.3], [0.8, -1.3]].map(([x, z]) => cyl([x, 0.33, z], [0.66, 0.22, 0.66], '#1b1b1b', [0, 0, 90]))] } },
  { id: 'box-crate', category: 'other', tags: ['box', 'crate', 'wooden', 'storage', 'cube'], model: { name: 'Wooden crate', parts: [box([0, 0.3, 0], [0.6, 0.6, 0.6], '#b08350'), box([0, 0.3, 0.301], [0.6, 0.08, 0.01], '#8a6235'), box([0, 0.3, -0.301], [0.6, 0.08, 0.01], '#8a6235')] } },
  { id: 'barrel', category: 'other', tags: ['barrel', 'cask', 'wooden', 'keg'], model: { name: 'Barrel', parts: [cyl([0, 0.45, 0], [0.6, 0.9, 0.6], '#9b6a3c'), torus([0, 0.15, 0], [0.62, 0.03, 0.62], '#555555', [90, 0, 0]), torus([0, 0.75, 0], [0.62, 0.03, 0.62], '#555555', [90, 0, 0])] } },
];

/** [tool_4 execute] (search): r10 query -> r11* library hits (thumbnails rendered client-side from each hit's model). */
export function tool4Search(query: string, limit = 8): LibraryHit[] {
  const { category, terms } = parseQuery(query);
  const scored = LIBRARY.map((a) => {
    const nameWords = new Set(keywords(a.model.name));
    const words = new Set([...a.tags, ...nameWords]);
    let score = 0;
    for (const t of terms) {
      if (nameWords.has(t)) score += 2;
      if (words.has(t)) score += 3;
      else if ([...words].some((w) => w.startsWith(t.slice(0, 4)) && t.length >= 4)) score += 1;
    }
    if (category && a.category === category) score += terms.length ? 1.5 : 2;
    return { a, score };
  })
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
  return scored.map(({ a, score }) => ({
    id: a.id,
    name: a.model.name,
    category: a.category,
    tags: a.tags,
    score,
    model: a.model,
  }));
}

/** [tool_4 execute] (fetch): r12 selected thumbnail -> r13 3D asset. */
export function tool4Fetch(id: string): Model3D | null {
  const a = LIBRARY.find((x) => x.id === id);
  return a ? structuredClone(a.model) : null;
}
