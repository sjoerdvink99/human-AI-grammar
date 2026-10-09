// tool_3: the layout editor.
//   [tool_3 modify] r2 + r3 + r7 selection + r8 placement -> new r2 + r3 (r1 is re-rendered afterwards)
import type { Asset, Layout, Placement } from '../types';
import { clampToRoom } from './geometry';

let counter = 0;
export const newItemId = () => `item-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Process 1: place the selected candidate (r7_1) at the specified placement (r8_1). */
export function placeAsset(layout: Layout, assets: Asset[], asset: Asset, placement: Placement) {
  const p = clampToRoom(asset, placement.x, placement.y, placement.rotation, layout);
  const item = { id: newItemId(), assetId: asset.id, x: p.x, y: p.y, rotation: norm(placement.rotation) };
  const items = asset.category === 'rug' ? [item, ...layout.items] : [...layout.items, item]; // rugs drawn first
  return {
    layout: { ...layout, items },
    assets: assets.some((a) => a.id === asset.id) ? assets : [...assets, asset],
  };
}

/** Process 2: move/rotate the selected piece (r7_2) to the specified placement (r8_2). */
export function moveItem(layout: Layout, assets: Asset[], itemId: string, placement: Placement) {
  const items = layout.items.map((it) => {
    if (it.id !== itemId) return it;
    const asset = assets.find((a) => a.id === it.assetId)!;
    const p = clampToRoom(asset, placement.x, placement.y, placement.rotation, layout);
    return { ...it, x: p.x, y: p.y, rotation: norm(placement.rotation) };
  });
  return { layout: { ...layout, items }, assets };
}

/** Process 2: removal is the empty placement. Unused sprites are dropped from r3. */
export function removeItem(layout: Layout, assets: Asset[], itemId: string) {
  const items = layout.items.filter((it) => it.id !== itemId);
  const used = new Set(items.map((i) => i.assetId));
  return { layout: { ...layout, items }, assets: assets.filter((a) => used.has(a.id)) };
}

const norm = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
