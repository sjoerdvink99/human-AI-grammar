// poly_assets: stand-in for the online 3D model library. Served by GET /api/assets?q=…
// Each asset carries procedural geometry (parts), search tags and suggested affordances.
import { MODELS, DEFAULT_LIBRARY } from '../public/js/shared/library.js';

const C = (s, d, p, c, r) => ({ s, d, p, c, ...(r ? { r } : {}) });

const EXTRA = {
  cactus: { name: 'Cactus', tags: ['desert', 'plant', 'western'], affordances: ['touch'], parts: [C('cyl', [0.15, 0.17, 1.4], [0, 0.7, 0], '#3f8f4f'), C('cyl', [0.08, 0.08, 0.5], [0.25, 0.9, 0], '#3f8f4f'), C('cyl', [0.08, 0.08, 0.4], [-0.25, 0.7, 0], '#3f8f4f')] },
  palm_tree: { name: 'Palm tree', tags: ['beach', 'island', 'tropical', 'tree'], affordances: [], parts: [C('cyl', [0.1, 0.16, 2.6], [0, 1.3, 0], '#8b6b3e'), C('cone', [1.2, 0.4], [0, 2.75, 0], '#2f9e44')] },
  pine_tree: { name: 'Pine tree', tags: ['forest', 'winter', 'tree'], affordances: [], parts: [C('cyl', [0.12, 0.15, 0.8], [0, 0.4, 0], '#5a3a1a'), C('cone', [0.9, 1.2], [0, 1.3, 0], '#1f5f3a'), C('cone', [0.7, 1.0], [0, 2.0, 0], '#237044')] },
  snowman: { name: 'Snowman', tags: ['winter', 'snow', 'christmas'], affordances: ['touch'], parts: [C('sphere', [0.4], [0, 0.4, 0], '#ffffff'), C('sphere', [0.28], [0, 1.0, 0], '#ffffff'), C('sphere', [0.18], [0, 1.4, 0], '#ffffff'), C('cone', [0.04, 0.2], [0, 1.4, 0.2], '#ff7f1f', [Math.PI / 2, 0, 0])] },
  ice_block: { name: 'Ice block', tags: ['winter', 'ice', 'frozen'], affordances: ['push', 'support'], parts: [C('box', [0.8, 0.8, 0.8], [0, 0.4, 0], '#bfe6ff')] },
  crystal: { name: 'Crystal', tags: ['fantasy', 'cave', 'gem', 'space'], affordances: ['grasp'], parts: [C('cone', [0.12, 0.5], [0, 0.25, 0], '#b46cff'), C('cone', [0.08, 0.3], [0.12, 0.15, 0.05], '#d39cff')] },
  space_crate: { name: 'Cargo pod', tags: ['space', 'sci-fi', 'container'], affordances: ['open', 'contain', 'support'], parts: [C('box', [0.7, 0.5, 0.5], [0, 0.25, 0], '#cfd6de'), C('box', [0.72, 0.08, 0.52], [0, 0.4, 0], '#ff7a1a')] },
  control_panel: { name: 'Control panel', tags: ['space', 'sci-fi', 'computer'], affordances: ['support', 'touch'], parts: [C('box', [1.0, 0.75, 0.5], [0, 0.375, 0], '#3c4654'), C('box', [0.9, 0.05, 0.45], [0, 0.78, 0], '#29e0ff')] },
  pilot_seat: { name: 'Pilot seat', tags: ['space', 'sci-fi', 'chair'], affordances: ['sit'], parts: [C('box', [0.55, 0.12, 0.55], [0, 0.45, 0], '#e8edf2'), C('box', [0.55, 0.7, 0.1], [0, 0.85, -0.23], '#e8edf2'), C('cyl', [0.08, 0.12, 0.4], [0, 0.2, 0], '#555')] },
  planet: { name: 'Planet', tags: ['space', 'scenery'], affordances: [], parts: [C('sphere', [1.2], [0, 3.5, 0], '#ff9f5a'), C('cyl', [1.9, 1.9, 0.03], [0, 3.5, 0], '#ffd6a8', [0.3, 0, 0])] },
  robot: { name: 'Robot', tags: ['space', 'sci-fi', 'toy'], affordances: ['touch'], parts: [C('box', [0.5, 0.6, 0.35], [0, 0.6, 0], '#a7b4c2'), C('box', [0.35, 0.3, 0.3], [0, 1.08, 0], '#a7b4c2'), C('cyl', [0.06, 0.06, 0.3], [0.12, 0.15, 0], '#555'), C('cyl', [0.06, 0.06, 0.3], [-0.12, 0.15, 0], '#555')] },
  pumpkin: { name: 'Pumpkin', tags: ['halloween', 'spooky', 'garden'], affordances: ['grasp'], parts: [C('sphere', [0.25], [0, 0.22, 0], '#ff7a1a'), C('cyl', [0.03, 0.03, 0.1], [0, 0.48, 0], '#3f6b2f')] },
  gravestone: { name: 'Gravestone', tags: ['halloween', 'spooky', 'haunted'], affordances: [], parts: [C('box', [0.6, 0.9, 0.15], [0, 0.45, 0], '#7a7f86')] },
  skull: { name: 'Skull', tags: ['halloween', 'pirate', 'spooky'], affordances: ['grasp'], parts: [C('sphere', [0.1], [0, 0.11, 0], '#f2efe6')] },
  candle: { name: 'Candle', tags: ['halloween', 'castle', 'light'], affordances: ['light', 'grasp'], parts: [C('cyl', [0.04, 0.04, 0.2], [0, 0.1, 0], '#f7f1dc'), C('cone', [0.02, 0.06], [0, 0.23, 0], '#ffb21f')] },
  anchor: { name: 'Ship anchor', tags: ['pirate', 'ocean', 'beach'], affordances: [], parts: [C('cyl', [0.05, 0.05, 1.0], [0, 0.5, 0], '#555c66'), C('cyl', [0.4, 0.4, 0.06], [0, 0.1, 0], '#555c66', [Math.PI / 2, 0, 0])] },
  shell: { name: 'Seashell', tags: ['ocean', 'beach', 'collectible'], affordances: [], parts: [C('cone', [0.08, 0.06], [0, 0.03, 0], '#ffd1c4')] },
  lollipop: { name: 'Giant lollipop', tags: ['candy', 'sweet', 'toy'], affordances: [], parts: [C('cyl', [0.04, 0.04, 1.2], [0, 0.6, 0], '#ffffff'), C('cyl', [0.4, 0.4, 0.08], [0, 1.4, 0], '#ff4fa3', [Math.PI / 2, 0, 0])] },
  cupcake: { name: 'Cupcake', tags: ['candy', 'sweet'], affordances: ['grasp'], parts: [C('cyl', [0.1, 0.08, 0.1], [0, 0.05, 0], '#c58b5a'), C('sphere', [0.11], [0, 0.13, 0], '#ff9ad5')] },
  hedge: { name: 'Hedge', tags: ['garden', 'boundary', 'forest'], affordances: [], parts: [C('box', [2.0, 1.1, 0.6], [0, 0.55, 0], '#2f7a35')] },
  log: { name: 'Log', tags: ['forest', 'seat', 'nature'], affordances: ['sit'], parts: [C('cyl', [0.22, 0.22, 1.4], [0, 0.22, 0], '#7a5230', [0, 0, Math.PI / 2])] },
  well: { name: 'Well', tags: ['castle', 'medieval', 'village'], affordances: ['contain'], parts: [C('cyl', [0.6, 0.6, 0.7], [0, 0.35, 0], '#8a8f98'), C('cone', [0.8, 0.4], [0, 1.6, 0], '#7a1f2b'), C('box', [0.06, 1.4, 0.06], [0.55, 0.7, 0], '#5a3a1a'), C('box', [0.06, 1.4, 0.06], [-0.55, 0.7, 0], '#5a3a1a')] },
  castle_tower: { name: 'Castle tower', tags: ['castle', 'medieval', 'scenery'], affordances: [], parts: [C('cyl', [1.0, 1.1, 5], [0, 2.5, 0], '#9aa0a8'), C('cone', [1.3, 2], [0, 6, 0], '#3a4f8f')] },
};

const fromLibrary = DEFAULT_LIBRARY.map((p) => ({ id: p.id, name: p.name, tags: ['adventure', 'fantasy', p.category], affordances: p.affordances, parts: MODELS[p.id] }));
const fromExtra = Object.entries(EXTRA).map(([id, a]) => ({ id, ...a }));

export const POLY_ASSETS = [...fromLibrary, ...fromExtra];

export function searchAssets(q = '') {
  const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return POLY_ASSETS;
  return POLY_ASSETS.filter((a) => terms.every((t) => a.name.toLowerCase().includes(t) || a.tags.some((g) => g.includes(t)) || a.id.includes(t)));
}
