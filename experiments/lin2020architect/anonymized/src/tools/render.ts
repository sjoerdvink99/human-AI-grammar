// Rendering of r1 (the room image) from r2 + r3. Runs after every [tool_3 modify] and [tool_4 compose].
import type { Asset, Layout } from '../types';
import { svgUrl } from '../catalog';

export const PX_PER_CM = 2;
const cache = new Map<string, Promise<HTMLImageElement>>();

function loadImage(asset: Asset) {
  if (!cache.has(asset.id)) {
    cache.set(asset.id, new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = svgUrl(asset.svg);
    }));
  }
  return cache.get(asset.id)!;
}

/** Draw the room onto a canvas context at `scale` px per cm. */
export async function drawRoom(ctx: CanvasRenderingContext2D, layout: Layout, assets: Asset[], scale: number) {
  const { width, depth } = layout.room;
  ctx.save();
  ctx.fillStyle = '#efe9df';
  ctx.fillRect(0, 0, width * scale, depth * scale);
  // floor boards
  ctx.strokeStyle = '#00000010';
  for (let y = 0; y < depth; y += 20) { ctx.beginPath(); ctx.moveTo(0, y * scale); ctx.lineTo(width * scale, y * scale); ctx.stroke(); }
  const byId = new Map(assets.map((a) => [a.id, a]));
  const imgs = await Promise.all(layout.items.map((it) => (byId.get(it.assetId) ? loadImage(byId.get(it.assetId)!) : null)));
  layout.items.forEach((it, i) => {
    const asset = byId.get(it.assetId), img = imgs[i];
    if (!asset || !img) return;
    ctx.save();
    ctx.translate(it.x * scale, it.y * scale);
    ctx.rotate((it.rotation * Math.PI) / 180);
    ctx.drawImage(img, (-asset.width / 2 - 2) * scale, (-asset.depth / 2 - 2) * scale, (asset.width + 4) * scale, (asset.depth + 4) * scale);
    ctx.restore();
  });
  ctx.strokeStyle = '#3a3a3a';
  ctx.lineWidth = 8;
  ctx.strokeRect(0, 0, width * scale, depth * scale);
  ctx.restore();
}

/** r1: PNG data URL of the room seen from above. */
export async function renderRoom(layout: Layout, assets: Asset[], scale = PX_PER_CM / 2): Promise<string> {
  const c = document.createElement('canvas');
  c.width = Math.round(layout.room.width * scale);
  c.height = Math.round(layout.room.depth * scale);
  await drawRoom(c.getContext('2d')!, layout, assets, scale);
  return c.toDataURL('image/png');
}
