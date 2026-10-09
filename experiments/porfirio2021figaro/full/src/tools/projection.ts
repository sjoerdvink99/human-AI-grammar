// [tool_1 translate]: layout → projected_layout (the image sent to the tabletop projector).
import type { Layout, LayoutItem, ProjectedLayout } from "../../shared/types.ts";

// Palette deliberately avoids the figurine marker colours (see markers.ts).
const REGION_FILLS = ["#2f4f3a", "#3b3f5c", "#5a4a3a", "#44503a", "#3a4f55", "#553a4f"];
const OBJECT_FILL = "#8a8a7a";

export function layoutHash(layout: Layout): string {
  const s = JSON.stringify(layout);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

export function drawLayout(ctx: CanvasRenderingContext2D, layout: Layout, opts: { projector: boolean; selectedId?: string | null }) {
  ctx.save();
  ctx.fillStyle = opts.projector ? "#16181c" : "#f4f1ea";
  ctx.fillRect(0, 0, layout.width, layout.height);
  if (!opts.projector) {
    ctx.strokeStyle = "#e2ddd2";
    ctx.lineWidth = 1;
    for (let x = 0; x < layout.width; x += 30) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, layout.height); ctx.stroke(); }
    for (let y = 0; y < layout.height; y += 30) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(layout.width, y); ctx.stroke(); }
  }
  const items = [...layout.items].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "region" ? -1 : 1));
  items.forEach((it, i) => {
    const fill = it.kind === "object" ? OBJECT_FILL : REGION_FILLS[i % REGION_FILLS.length];
    ctx.globalAlpha = opts.projector ? 1 : 0.75;
    ctx.fillStyle = fill;
    if (it.kind === "object") roundRect(ctx, it, 6);
    else ctx.fillRect(it.x, it.y, it.w, it.h);
    ctx.globalAlpha = 1;
    ctx.lineWidth = it.id === opts.selectedId ? 3 : 1.5;
    ctx.strokeStyle = it.id === opts.selectedId ? "#e0b000" : opts.projector ? "#cfcfc4" : "#555";
    ctx.setLineDash(it.kind === "region" ? [6, 4] : []);
    ctx.strokeRect(it.x, it.y, it.w, it.h);
    ctx.setLineDash([]);
    ctx.fillStyle = opts.projector ? "#f0f0e6" : "#fff";
    ctx.font = `${it.kind === "region" ? "600 14px" : "12px"} system-ui, sans-serif`;
    ctx.fillText(it.name || "(unnamed)", it.x + 6, it.y + 18);
  });
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, r: LayoutItem, rad: number) {
  ctx.beginPath();
  ctx.moveTo(r.x + rad, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  ctx.closePath();
  ctx.fill();
}

export function projectLayout(layout: Layout): ProjectedLayout {
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d")!;
  drawLayout(ctx, layout, { projector: true });
  return { dataUrl: canvas.toDataURL("image/png"), width: layout.width, height: layout.height, layoutHash: layoutHash(layout) };
}

/** Smallest named item containing the point (objects win over regions when nested). */
export function regionAt(layout: Layout, x: number, y: number): string | null {
  let best: LayoutItem | null = null;
  for (const it of layout.items) {
    if (x >= it.x && x <= it.x + it.w && y >= it.y && y <= it.y + it.h) {
      if (!best || it.w * it.h < best.w * best.h) best = it;
    }
  }
  return best ? best.name || best.id : null;
}

export function regionCenter(layout: Layout, name: string): { x: number; y: number } | null {
  const it = layout.items.find((i) => (i.name || i.id) === name);
  return it ? { x: it.x + it.w / 2, y: it.y + it.h / 2 } : null;
}
