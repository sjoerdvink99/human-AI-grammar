// P4 [tool_4 compose]: selected_assets* + asset_categories* + theme -> sandbox_scene + custom_proxy_library*
import type { Behaviour, ObjectClass, PlacedProxy, ProxyAsset, VirtualScene } from '../../shared/types.ts';
import type { PolyAsset } from '../assets/poly.ts';
import { DEFAULT_ROOM_PALETTE, SAMPLE_ROOM_SURFACES, type RoomPalette } from './sampleRoom.ts';

export interface CustomLibrary {
  id: string;
  name: string; // the theme
  assets: ProxyAsset[];
  sandbox: { scene: VirtualScene; palette: RoomPalette };
  createdAt: number;
}

const BEHAVIOUR_BY_CLASS: Record<ObjectClass, Behaviour> = {
  table: 'collect', shelf: 'collect', box: 'collect', bed: 'collect', sofa: 'collect', screen: 'collect',
  chair: 'goal', door: 'goal', floor: 'hazard', wall: 'decor', window: 'decor', other: 'collect',
};

// Sandbox surfaces for classes that the synthetic room does not contain.
const SURFACE_FALLBACK: Partial<Record<ObjectClass, ObjectClass>> = {
  bed: 'floor', sofa: 'chair', screen: 'wall', other: 'table',
};

const THEME_PALETTES: [RegExp, RoomPalette][] = [
  [/space|galax|star|alien|sci/i, { wall: '#1f2340', floor: '#3a3f5c', wood: '#6b6f8f', accent: '#7b5ce0', glass: '#0b0d1a' }],
  [/forest|jungle|nature|wood|garden/i, { wall: '#cfe3c2', floor: '#6b5a3a', wood: '#4a3a22', accent: '#2e8b57', glass: '#bfe6ff' }],
  [/ocean|sea|beach|water|pirate/i, { wall: '#bfe0ef', floor: '#e3cf9c', wood: '#7a5a3a', accent: '#2a7fb0', glass: '#6ac0e0' }],
  [/halloween|spooky|ghost|haunt|horror/i, { wall: '#3b2b40', floor: '#2b2125', wood: '#1d1418', accent: '#e67e22', glass: '#5a4d6b' }],
  [/desert|sand|egypt/i, { wall: '#f0d9a8', floor: '#c9a46a', wood: '#8a5a2b', accent: '#c0392b', glass: '#ffeebb' }],
];

function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function paletteForTheme(theme: string): RoomPalette {
  for (const [re, p] of THEME_PALETTES) if (re.test(theme)) return p;
  if (!theme.trim()) return DEFAULT_ROOM_PALETTE;
  const hue = hash(theme) % 360;
  return {
    wall: `hsl(${hue} 30% 82%)`, floor: `hsl(${hue} 25% 40%)`, wood: `hsl(${hue} 30% 25%)`,
    accent: `hsl(${(hue + 150) % 360} 45% 45%)`, glass: `hsl(${(hue + 180) % 360} 60% 85%)`,
  };
}

export function composeLibrary(selected: PolyAsset[], categories: ObjectClass[], theme: string): CustomLibrary {
  if (selected.length === 0) throw new Error('Select at least one asset.');
  if (categories.length !== selected.length) throw new Error('Every selected asset needs a category.');
  const name = theme.trim() || 'Untitled theme';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'theme';

  const assets: ProxyAsset[] = selected.map((a, i) => {
    const cls = categories[i];
    const behaviour = BEHAVIOUR_BY_CLASS[cls];
    return {
      id: `${slug}-${a.id}`,
      name: a.name,
      svg: a.svg,
      fits: [cls],
      behaviour,
      points: behaviour === 'collect' ? 10 * (1 + (hash(a.id) % 5)) : behaviour === 'goal' ? 100 : 0,
    };
  });

  // Lay the library out on the matching surfaces of the synthetic sandbox room.
  const perSurface = new Map<ObjectClass, number>();
  const placements: PlacedProxy[] = assets.map((a, i) => {
    const cls = a.fits[0];
    const surfaceCls = SAMPLE_ROOM_SURFACES.some((s) => s.cls === cls) ? cls : SURFACE_FALLBACK[cls] ?? 'floor';
    const surf = SAMPLE_ROOM_SURFACES.find((s) => s.cls === surfaceCls)!.rect;
    const k = perSurface.get(surfaceCls) ?? 0;
    perSurface.set(surfaceCls, k + 1);
    const scale = 0.1;
    const x = surf.x + Math.min(surf.w - 0.02, 0.05 + k * 0.11) ;
    const vertical = ['wall', 'door', 'window'].includes(surfaceCls);
    const y = vertical ? surf.y + surf.h / 2 : surf.y - scale * (4 / 3) * 0.4; // sit on top of horizontal surfaces
    return { uid: `sandbox-${i}`, assetId: a.id, planeId: `surface_${surfaceCls}`, x, y, scale, rotation: 0 };
  });

  return {
    id: `${slug}-${Date.now().toString(36)}`,
    name,
    assets,
    sandbox: { scene: { placements, version: 1 }, palette: paletteForTheme(name) },
    createdAt: Date.now(),
  };
}
