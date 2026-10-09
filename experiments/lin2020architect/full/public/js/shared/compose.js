// tool_4 compose: selected_assets + asset_categories + theme -> sandbox_scene + custom_proxy_library.
import { CATEGORIES } from './library.js';

const PALETTES = [
  { keys: ['forest', 'jungle', 'wood', 'nature', 'garden'], sky: '#9fd4a8', ground: '#3d6b35', fog: '#b9dcb9' },
  { keys: ['space', 'galaxy', 'alien', 'planet', 'star', 'sci'], sky: '#0b0f2a', ground: '#2a2d3e', fog: '#141836' },
  { keys: ['ocean', 'sea', 'underwater', 'beach', 'pirate', 'island'], sky: '#4fb3d9', ground: '#d8c28a', fog: '#8fd0e8' },
  { keys: ['desert', 'egypt', 'sand', 'western'], sky: '#f2c98a', ground: '#d9a65b', fog: '#f5dcb0' },
  { keys: ['snow', 'ice', 'winter', 'arctic', 'christmas', 'frozen'], sky: '#dbe9f5', ground: '#f4f7fb', fog: '#e6eef7' },
  { keys: ['halloween', 'spooky', 'haunted', 'horror', 'night', 'dungeon'], sky: '#1b1026', ground: '#2b2b2b', fog: '#2a1a3a' },
  { keys: ['candy', 'sweet', 'toy', 'cartoon'], sky: '#ffd1ec', ground: '#ffb3d9', fog: '#ffe3f2' },
  { keys: ['castle', 'medieval', 'knight', 'tavern', 'adventure', 'fantasy'], sky: '#a9c6e8', ground: '#6b7a5a', fog: '#c9d6e6' },
];
const DEFAULT_PALETTE = { sky: '#a9c6e8', ground: '#6b7a5a', fog: '#c9d6e6' };

export function paletteForTheme(theme) {
  const t = theme.toLowerCase();
  const hit = PALETTES.find((p) => p.keys.some((k) => t.includes(k)));
  return hit ? { sky: hit.sky, ground: hit.ground, fog: hit.fog } : { ...DEFAULT_PALETTE };
}

/**
 * @param {{id:string,name:string,parts:any[],affordances?:string[]}[]} selectedAssets
 * @param {Record<string,string>} assetCategories assetId -> category
 * @param {string} theme
 */
export function composeSandbox(selectedAssets, assetCategories, theme) {
  const errors = [];
  const name = (theme || '').trim();
  if (!name) errors.push('Describe a theme.');
  if (!selectedAssets.length) errors.push('Select at least one model.');
  for (const a of selectedAssets) {
    if (!CATEGORIES.includes(assetCategories[a.id])) errors.push(`Choose a role for ${a.name}.`);
  }
  const proxies = selectedAssets.filter((a) => assetCategories[a.id] !== 'scene');
  if (!proxies.some((a) => assetCategories[a.id] === 'interactable')) errors.push('Mark at least one model as an interactable.');
  if (errors.length) return { errors };

  const sceneAssets = selectedAssets.filter((a) => assetCategories[a.id] === 'scene');
  // Scene elements are arranged on a ring outside the play area so they never cover physical objects.
  const sceneElements = [];
  const count = Math.max(8, sceneAssets.length * 4);
  for (let i = 0; i < (sceneAssets.length ? count : 0); i++) {
    const a = sceneAssets[i % sceneAssets.length];
    const angle = (i / count) * Math.PI * 2;
    const r = 9 + ((i * 37) % 5);
    sceneElements.push({ assetId: a.id, position: { x: Math.cos(angle) * r, y: 0, z: Math.sin(angle) * r }, rotationY: angle, scale: 1 + ((i * 13) % 5) / 10 });
  }

  const sandbox_scene = {
    id: `theme-${Date.now()}`,
    name: name.slice(0, 60),
    theme: name,
    palette: paletteForTheme(name),
    sceneElements,
    sceneModels: Object.fromEntries(sceneAssets.map((a) => [a.id, a.parts])),
  };
  const custom_proxy_library = proxies.map((a) => ({
    id: a.id,
    name: a.name,
    category: assetCategories[a.id],
    affordances: assetCategories[a.id] === 'interactable' ? (a.affordances?.length ? a.affordances : ['touch']) : [],
    parts: a.parts,
  }));
  return { sandbox_scene, custom_proxy_library };
}
