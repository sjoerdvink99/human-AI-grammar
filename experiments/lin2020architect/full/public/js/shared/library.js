// proxy_library (default "Adventure" theme) and the physical object classes model_1 may assign.
// Models are low-poly compositions of primitives so they need no external files.
// part: { s: 'box'|'cyl'|'sphere'|'cone', d: dims, p: [x,y,z] (metres, y up, base at 0), c: hex color, r?: [rx,ry,rz] }

/** object_class vocabulary — the fixed set model_1 may output (plus 'none'). */
export const SUPPORTED_CLASSES = [
  'chair', 'sofa', 'bed', 'table', 'desk', 'cabinet', 'door', 'box', 'ball',
  'bottle', 'cup', 'book', 'laptop', 'plant', 'lamp', 'trash_can',
];

/** Interaction affordances of each physical object class (used by tool_2 match). */
export const CLASS_AFFORDANCES = {
  chair: ['sit'],
  sofa: ['sit', 'lie'],
  bed: ['lie', 'sit'],
  table: ['support'],
  desk: ['support'],
  cabinet: ['open', 'contain', 'support'],
  door: ['open', 'pass'],
  box: ['grasp', 'contain', 'push'],
  ball: ['grasp', 'throw'],
  bottle: ['grasp', 'drink'],
  cup: ['grasp', 'drink'],
  book: ['grasp', 'open'],
  laptop: ['grasp', 'open'],
  plant: ['touch'],
  lamp: ['light'],
  trash_can: ['contain', 'push'],
};

export const CATEGORIES = ['scene', 'boundary', 'obstacle', 'interactable', 'game_object'];

/** Verb shown to the player when interacting with a proxy that has this affordance. */
export const AFFORDANCE_VERBS = {
  sit: 'Sit on', lie: 'Rest on', support: 'Touch', open: 'Open', contain: 'Search',
  pass: 'Walk through', grasp: 'Pick up', throw: 'Hold', drink: 'Drink from',
  touch: 'Touch', light: 'Light', push: 'Push',
};

const WOOD = '#8b5a2b', DARK = '#5a3a1a', STONE = '#8a8f98', GOLD = '#e8b923', GREEN = '#3f8f3f';

/** Shared model geometry definitions (also used by the asset catalog). */
export const MODELS = {
  stool: [
    { s: 'cyl', d: [0.22, 0.22, 0.05], p: [0, 0.45, 0], c: WOOD },
    { s: 'cyl', d: [0.03, 0.03, 0.45], p: [0.14, 0.22, 0.14], c: DARK },
    { s: 'cyl', d: [0.03, 0.03, 0.45], p: [-0.14, 0.22, 0.14], c: DARK },
    { s: 'cyl', d: [0.03, 0.03, 0.45], p: [0, 0.22, -0.18], c: DARK },
  ],
  throne: [
    { s: 'box', d: [0.55, 0.45, 0.5], p: [0, 0.225, 0], c: '#7a1f2b' },
    { s: 'box', d: [0.55, 0.8, 0.1], p: [0, 0.8, -0.22], c: '#7a1f2b' },
    { s: 'box', d: [0.6, 0.06, 0.55], p: [0, 0.46, 0], c: GOLD },
    { s: 'cone', d: [0.06, 0.15], p: [0.24, 1.27, -0.22], c: GOLD },
    { s: 'cone', d: [0.06, 0.15], p: [-0.24, 1.27, -0.22], c: GOLD },
  ],
  bench: [
    { s: 'box', d: [1.4, 0.08, 0.4], p: [0, 0.45, 0], c: WOOD },
    { s: 'box', d: [0.08, 0.45, 0.35], p: [0.6, 0.22, 0], c: DARK },
    { s: 'box', d: [0.08, 0.45, 0.35], p: [-0.6, 0.22, 0], c: DARK },
  ],
  hay_bed: [
    { s: 'box', d: [1.0, 0.3, 2.0], p: [0, 0.15, 0], c: DARK },
    { s: 'box', d: [0.95, 0.18, 1.95], p: [0, 0.38, 0], c: '#d9c36a' },
    { s: 'box', d: [0.6, 0.12, 0.35], p: [0, 0.52, -0.75], c: '#f0e6c8' },
  ],
  wooden_table: [
    { s: 'box', d: [1.2, 0.06, 0.8], p: [0, 0.74, 0], c: WOOD },
    { s: 'box', d: [0.07, 0.72, 0.07], p: [0.52, 0.36, 0.33], c: DARK },
    { s: 'box', d: [0.07, 0.72, 0.07], p: [-0.52, 0.36, 0.33], c: DARK },
    { s: 'box', d: [0.07, 0.72, 0.07], p: [0.52, 0.36, -0.33], c: DARK },
    { s: 'box', d: [0.07, 0.72, 0.07], p: [-0.52, 0.36, -0.33], c: DARK },
  ],
  altar: [
    { s: 'box', d: [1.0, 0.85, 0.6], p: [0, 0.425, 0], c: STONE },
    { s: 'box', d: [1.1, 0.08, 0.7], p: [0, 0.89, 0], c: '#b8bcc4' },
    { s: 'sphere', d: [0.07], p: [0, 1.0, 0], c: '#7fd3ff' },
  ],
  treasure_chest: [
    { s: 'box', d: [0.8, 0.45, 0.5], p: [0, 0.225, 0], c: WOOD },
    { s: 'cyl', d: [0.25, 0.25, 0.8], p: [0, 0.45, 0], c: DARK, r: [0, 0, Math.PI / 2] },
    { s: 'box', d: [0.1, 0.12, 0.04], p: [0, 0.42, 0.26], c: GOLD },
  ],
  barrel: [
    { s: 'cyl', d: [0.3, 0.3, 0.9], p: [0, 0.45, 0], c: WOOD },
    { s: 'cyl', d: [0.31, 0.31, 0.05], p: [0, 0.15, 0], c: '#444' },
    { s: 'cyl', d: [0.31, 0.31, 0.05], p: [0, 0.75, 0], c: '#444' },
  ],
  crate: [
    { s: 'box', d: [0.5, 0.5, 0.5], p: [0, 0.25, 0], c: '#b07a3c' },
    { s: 'box', d: [0.52, 0.06, 0.52], p: [0, 0.25, 0], c: DARK },
  ],
  potion: [
    { s: 'sphere', d: [0.07], p: [0, 0.07, 0], c: '#c13cff' },
    { s: 'cyl', d: [0.025, 0.025, 0.08], p: [0, 0.17, 0], c: '#d9d9ff' },
    { s: 'cyl', d: [0.03, 0.03, 0.02], p: [0, 0.22, 0], c: DARK },
  ],
  goblet: [
    { s: 'cyl', d: [0.05, 0.05, 0.015], p: [0, 0.008, 0], c: GOLD },
    { s: 'cyl', d: [0.012, 0.012, 0.1], p: [0, 0.06, 0], c: GOLD },
    { s: 'cyl', d: [0.06, 0.035, 0.08], p: [0, 0.15, 0], c: GOLD },
  ],
  magic_orb: [
    { s: 'sphere', d: [0.11], p: [0, 0.11, 0], c: '#38c6ff' },
  ],
  spellbook: [
    { s: 'box', d: [0.24, 0.05, 0.3], p: [0, 0.025, 0], c: '#2b3f8f' },
    { s: 'box', d: [0.22, 0.04, 0.28], p: [0.01, 0.025, 0], c: '#f3ead2' },
  ],
  lantern: [
    { s: 'box', d: [0.14, 0.2, 0.14], p: [0, 0.1, 0], c: '#ffd36b' },
    { s: 'cone', d: [0.11, 0.08], p: [0, 0.24, 0], c: '#333' },
  ],
  magic_portal: [
    { s: 'box', d: [0.12, 2.1, 0.12], p: [0.5, 1.05, 0], c: STONE },
    { s: 'box', d: [0.12, 2.1, 0.12], p: [-0.5, 1.05, 0], c: STONE },
    { s: 'box', d: [1.12, 0.14, 0.14], p: [0, 2.12, 0], c: STONE },
    { s: 'box', d: [0.88, 2.0, 0.04], p: [0, 1.0, 0], c: '#7b5cff' },
  ],
  mushroom: [
    { s: 'cyl', d: [0.08, 0.1, 0.35], p: [0, 0.175, 0], c: '#f2ead8' },
    { s: 'sphere', d: [0.25], p: [0, 0.38, 0], c: '#d33a2c' },
  ],
  torch_stand: [
    { s: 'cyl', d: [0.04, 0.06, 1.4], p: [0, 0.7, 0], c: DARK },
    { s: 'cone', d: [0.1, 0.25], p: [0, 1.52, 0], c: '#ff8a1f' },
  ],
  stone_wall: [
    { s: 'box', d: [2.0, 1.6, 0.3], p: [0, 0.8, 0], c: STONE },
    { s: 'box', d: [2.05, 0.12, 0.34], p: [0, 1.6, 0], c: '#6f747c' },
  ],
  fence: [
    { s: 'box', d: [2.0, 0.08, 0.05], p: [0, 0.8, 0], c: WOOD },
    { s: 'box', d: [2.0, 0.08, 0.05], p: [0, 0.4, 0], c: WOOD },
    { s: 'box', d: [0.1, 1.0, 0.1], p: [0.95, 0.5, 0], c: DARK },
    { s: 'box', d: [0.1, 1.0, 0.1], p: [-0.95, 0.5, 0], c: DARK },
    { s: 'box', d: [0.1, 1.0, 0.1], p: [0, 0.5, 0], c: DARK },
  ],
  rock: [
    { s: 'sphere', d: [0.45], p: [0, 0.3, 0], c: '#777b80' },
    { s: 'sphere', d: [0.28], p: [0.35, 0.18, 0.1], c: '#6b6f74' },
  ],
  bush: [
    { s: 'sphere', d: [0.4], p: [0, 0.35, 0], c: GREEN },
    { s: 'sphere', d: [0.3], p: [0.3, 0.28, 0.1], c: '#357a35' },
    { s: 'sphere', d: [0.3], p: [-0.28, 0.26, -0.05], c: '#4a9e4a' },
  ],
  tree: [
    { s: 'cyl', d: [0.15, 0.2, 1.6], p: [0, 0.8, 0], c: DARK },
    { s: 'cone', d: [0.9, 1.8], p: [0, 2.3, 0], c: '#2f6f3a' },
  ],
  coin: [
    { s: 'cyl', d: [0.08, 0.08, 0.02], p: [0, 0.1, 0], c: GOLD, r: [Math.PI / 2, 0, 0] },
  ],
  gem: [
    { s: 'cone', d: [0.08, 0.12], p: [0, 0.16, 0], c: '#2ee6a8' },
    { s: 'cone', d: [0.08, 0.08], p: [0, 0.06, 0], c: '#2ee6a8', r: [Math.PI, 0, 0] },
  ],
};

/** Default proxy_library. */
export const DEFAULT_LIBRARY = [
  ['stool', 'Stool', 'interactable', ['sit']],
  ['throne', 'Throne', 'interactable', ['sit']],
  ['bench', 'Bench', 'interactable', ['sit', 'lie', 'support']],
  ['hay_bed', 'Hay bed', 'interactable', ['lie', 'sit']],
  ['wooden_table', 'Wooden table', 'interactable', ['support']],
  ['altar', 'Altar', 'interactable', ['support']],
  ['treasure_chest', 'Treasure chest', 'interactable', ['open', 'contain', 'support']],
  ['barrel', 'Barrel', 'interactable', ['push', 'contain', 'support']],
  ['crate', 'Crate', 'interactable', ['grasp', 'push', 'contain']],
  ['potion', 'Potion', 'interactable', ['grasp', 'drink']],
  ['goblet', 'Goblet', 'interactable', ['grasp', 'drink']],
  ['magic_orb', 'Magic orb', 'interactable', ['grasp', 'throw']],
  ['spellbook', 'Spellbook', 'interactable', ['grasp', 'open']],
  ['lantern', 'Lantern', 'interactable', ['grasp', 'light']],
  ['magic_portal', 'Magic portal', 'interactable', ['pass', 'open']],
  ['mushroom', 'Giant mushroom', 'interactable', ['touch']],
  ['torch_stand', 'Torch stand', 'interactable', ['light']],
  ['stone_wall', 'Stone wall', 'boundary', []],
  ['fence', 'Fence', 'boundary', []],
  ['rock', 'Rock', 'obstacle', []],
  ['bush', 'Bush', 'obstacle', []],
  ['tree', 'Tree', 'obstacle', []],
  ['coin', 'Coin', 'game_object', []],
  ['gem', 'Gem', 'game_object', []],
].map(([id, name, category, affordances]) => ({ id, name, category, affordances, parts: MODELS[id] }));

/** Height of the top surface of a model (for proxies that afford 'support'). */
export function modelHeight(parts) {
  let top = 0;
  for (const part of parts) {
    const h = part.s === 'sphere' ? part.d[0] : part.s === 'cone' ? part.d[1] / 2 : part.s === 'cyl' ? part.d[2] / 2 : part.d[1] / 2;
    top = Math.max(top, part.p[1] + h);
  }
  return top;
}
