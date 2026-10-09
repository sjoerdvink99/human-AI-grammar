// A starting room so processes 1-3 can run before anything is composed.
import type { Layout } from './types';
import { assetById } from './catalog';

export const SAMPLE_LAYOUT: Layout = {
  room: { width: 520, depth: 420 },
  items: [
    { id: 's-rug', assetId: 'scandinavian-rug', x: 260, y: 270, rotation: 0 },
    { id: 's-sofa', assetId: 'scandinavian-sofa', x: 260, y: 370, rotation: 180 },
    { id: 's-table', assetId: 'modern-coffee-table', x: 260, y: 260, rotation: 0 },
    { id: 's-shelf', assetId: 'scandinavian-shelf', x: 90, y: 20, rotation: 0 },
    { id: 's-arm', assetId: 'scandinavian-armchair', x: 70, y: 250, rotation: 270 },
    { id: 's-plant', assetId: 'scandinavian-plant', x: 490, y: 30, rotation: 0 },
  ],
};
export const SAMPLE_ASSETS = [...new Set(SAMPLE_LAYOUT.items.map((i) => i.assetId))].map((id) => assetById(id)!);
