// The asset library: (assets_1: artifact spatial)* and (manual_assets_1: artifact spatial)*.
// Assets are procedural compositions of primitives so the app has no external downloads.
// Ids are deliberately opaque: semantic labels come from the vision model (process 1).
import type { Asset, AssetPart, Vec3 } from './types.js';

const box = (pos: Vec3, size: Vec3, color: string): AssetPart => ({ shape: 'box', pos, size, color });
const cyl = (pos: Vec3, size: Vec3, color: string): AssetPart => ({ shape: 'cylinder', pos, size, color });
const sph = (pos: Vec3, r: number, color: string): AssetPart => ({ shape: 'sphere', pos, size: [r, r, r], color });
const cone = (pos: Vec3, size: Vec3, color: string): AssetPart => ({ shape: 'cone', pos, size, color });

function legs4(w: number, d: number, h: number, t: number, color: string): AssetPart[] {
  const x = w / 2 - t / 2, z = d / 2 - t / 2;
  return [[-x, -z], [x, -z], [-x, z], [x, z]].map(([lx, lz]) => box([lx, h / 2, lz], [t, h, t], color));
}

const WOOD = '#9b6b43', DARK = '#3b2f2a', WHITE = '#f2efe9', GREEN = '#3f8f4a', METAL = '#8d939b';

export const ASSETS: Asset[] = [
  { id: 'a01', catalogCategory: 'furniture', parts: [...legs4(0.45, 0.45, 0.45, 0.05, WOOD), box([0, 0.47, 0], [0.45, 0.05, 0.45], WOOD), box([0, 0.75, -0.2], [0.45, 0.55, 0.05], WOOD)] },
  { id: 'a02', catalogCategory: 'furniture', parts: [...legs4(1.4, 0.8, 0.72, 0.07, WOOD), box([0, 0.74, 0], [1.4, 0.05, 0.8], WOOD)] },
  { id: 'a03', catalogCategory: 'furniture', parts: [box([0, 0.25, 0], [2, 0.4, 0.9], '#5a6fa8'), box([0, 0.65, -0.35], [2, 0.5, 0.2], '#5a6fa8'), box([-0.95, 0.5, 0], [0.15, 0.4, 0.9], '#4c5f93'), box([0.95, 0.5, 0], [0.15, 0.4, 0.9], '#4c5f93')] },
  { id: 'a04', catalogCategory: 'furniture', parts: [box([0, 0.2, 0], [1.6, 0.4, 2.0], DARK), box([0, 0.48, 0.05], [1.5, 0.16, 1.9], WHITE), box([0, 0.65, -0.75], [1.2, 0.18, 0.35], WHITE), box([0, 0.6, -1.0], [1.6, 1.0, 0.08], DARK)] },
  { id: 'a05', catalogCategory: 'furniture', parts: [box([0, 0.9, -0.15], [0.9, 1.8, 0.04], WOOD), box([-0.43, 0.9, 0], [0.04, 1.8, 0.32], WOOD), box([0.43, 0.9, 0], [0.04, 1.8, 0.32], WOOD), ...[0.02, 0.45, 0.9, 1.35, 1.78].map((y) => box([0, y, 0], [0.86, 0.03, 0.32], WOOD)), box([-0.2, 0.6, 0], [0.08, 0.25, 0.22], '#c0392b'), box([-0.08, 0.6, 0], [0.06, 0.28, 0.22], '#2e86c1'), box([0.1, 1.05, 0], [0.1, 0.22, 0.22], '#27ae60')] },
  { id: 'a06', catalogCategory: 'furniture', parts: [cyl([0, 0.22, 0], [0.18, 0.44, 0.18], METAL), cyl([0, 0.46, 0], [0.2, 0.05, 0.2], DARK)] },
  { id: 'a07', catalogCategory: 'furniture', parts: [box([0, 0.2, 0], [1.2, 0.4, 0.45], WHITE), box([0, 0.42, 0], [1.22, 0.04, 0.47], WOOD)] },
  { id: 'a08', catalogCategory: 'lighting', parts: [cyl([0, 0.02, 0], [0.18, 0.04, 0.18], DARK), cyl([0, 0.8, 0], [0.02, 1.6, 0.02], DARK), cone([0, 1.6, 0], [0.22, 0.3, 0.22], '#f4e3b2')] },
  { id: 'a09', catalogCategory: 'lighting', parts: [cyl([0, 0.03, 0], [0.08, 0.06, 0.08], WHITE), cyl([0, 0.18, 0], [0.015, 0.3, 0.015], METAL), cyl([0, 0.36, 0], [0.12, 0.16, 0.12], '#e8b04a')] },
  { id: 'a10', catalogCategory: 'lighting', parts: [cyl([0, 1.8, 0], [0.04, 3.6, 0.04], '#2d3436'), box([0.3, 3.6, 0], [0.7, 0.06, 0.08], '#2d3436'), sph([0.6, 3.5, 0], 0.12, '#fff3b0')] },
  { id: 'a11', catalogCategory: 'plants', parts: [cyl([0, 0.15, 0], [0.16, 0.3, 0.13], '#c8693a'), sph([0, 0.55, 0], 0.28, GREEN), sph([0.12, 0.75, 0.05], 0.18, '#4fa65a')] },
  { id: 'a12', catalogCategory: 'plants', parts: [cyl([0, 1.0, 0], [0.15, 2.0, 0.15], '#6b4a2b'), sph([0, 2.4, 0], 0.9, '#2f7d32'), sph([0.4, 2.9, 0.2], 0.55, '#388e3c')] },
  { id: 'a13', catalogCategory: 'plants', parts: [cyl([0, 0.08, 0], [0.12, 0.16, 0.1], '#d35400'), cyl([0, 0.4, 0], [0.07, 0.5, 0.07], '#6aa84f'), cyl([0.1, 0.45, 0], [0.04, 0.2, 0.04], '#6aa84f')] },
  { id: 'a14', catalogCategory: 'plants', parts: [cone([0, 1.6, 0], [0.9, 2.6, 0.9], '#1e5631'), cyl([0, 0.15, 0], [0.12, 0.3, 0.12], '#5d4037')] },
  { id: 'a15', catalogCategory: 'decor', parts: [box([0, 0.005, 0], [2.0, 0.01, 1.4], '#a33b3b'), box([0, 0.006, 0], [1.6, 0.01, 1.0], '#d9a441')] },
  { id: 'a16', catalogCategory: 'decor', parts: [cyl([0, 0.15, 0], [0.09, 0.3, 0.12], '#2e86c1'), cyl([0, 0.33, 0], [0.05, 0.06, 0.05], '#2e86c1')] },
  { id: 'a17', catalogCategory: 'decor', parts: [box([0, 1.4, 0], [0.9, 0.65, 0.04], '#6e4b2a'), box([0, 1.4, 0.02], [0.8, 0.55, 0.02], '#e67e22'), box([0.1, 1.45, 0.035], [0.3, 0.25, 0.01], '#2980b9')] },
  { id: 'a18', catalogCategory: 'decor', parts: [sph([0, 0.6, 0], 0.6, '#ecf0f1'), cyl([0, 0.02, 0], [0.4, 0.04, 0.4], '#bdc3c7')] },
  { id: 'a19', catalogCategory: 'electronics', parts: [box([0, 0.9, 0], [1.2, 0.7, 0.05], '#111'), box([0, 0.9, 0.026], [1.12, 0.62, 0.01], '#1f3a5f'), box([0, 0.5, 0], [0.3, 0.1, 0.2], '#222')] },
  { id: 'a20', catalogCategory: 'electronics', parts: [box([0, 0.15, 0], [0.4, 0.02, 0.28], '#555'), box([0, 0.3, -0.13], [0.4, 0.27, 0.02], '#333'), box([0, 0.3, -0.118], [0.36, 0.23, 0.005], '#5dade2')] },
  { id: 'a21', catalogCategory: 'outdoor', parts: [...legs4(1.6, 0.45, 0.42, 0.06, '#424242'), ...[-0.12, 0, 0.12].map((z) => box([0, 0.44, z], [1.6, 0.04, 0.1], '#a0522d')), box([0, 0.75, -0.2], [1.6, 0.25, 0.04], '#a0522d')] },
  { id: 'a22', catalogCategory: 'outdoor', parts: [sph([0, 0.25, 0], 0.4, '#7f8c8d'), sph([0.3, 0.18, 0.1], 0.25, '#95a5a6')] },
  { id: 'a23', catalogCategory: 'outdoor', parts: [...[-0.9, -0.3, 0.3, 0.9].map((x) => box([x, 0.5, 0], [0.08, 1.0, 0.08], WHITE)), box([0, 0.75, 0], [2.0, 0.08, 0.04], WHITE), box([0, 0.3, 0], [2.0, 0.08, 0.04], WHITE)] },
  { id: 'a24', catalogCategory: 'outdoor', parts: [cyl([0, 0.4, 0], [0.25, 0.8, 0.25], '#2c3e50'), cyl([0, 0.82, 0], [0.27, 0.04, 0.27], '#34495e')] },
];

export const CATALOG_CATEGORIES = [...new Set(ASSETS.map((a) => a.catalogCategory))];

export function getAsset(id: string): Asset | undefined {
  return ASSETS.find((a) => a.id === id);
}

/** Local-space bounding box size of an asset. */
export function assetBBoxSize(asset: Asset): Vec3 {
  let min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of asset.parts) {
    const half: Vec3 = p.shape === 'box' ? [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2]
      : p.shape === 'sphere' ? [p.size[0], p.size[0], p.size[0]]
      : [Math.max(p.size[0], p.size[2]), p.size[1] / 2, Math.max(p.size[0], p.size[2])];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p.pos[i] - half[i]);
      max[i] = Math.max(max[i], p.pos[i] + half[i]);
    }
  }
  return [0, 1, 2].map((i) => +(max[i] - min[i]).toFixed(2)) as Vec3;
}
