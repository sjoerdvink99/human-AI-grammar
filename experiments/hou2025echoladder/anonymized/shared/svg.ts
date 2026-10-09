import { ASSET_BY_ID } from "./assets";
import type { Asset, Scene, SceneObject } from "./types";

// Deterministic SVG renderers shared by the server (tool translate → PNG) and the client (interactive view).

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Top view of an asset's parts in its local frame (origin = footprint centre). */
export function assetTopSvg(asset: Asset): string {
  const parts = [...asset.parts].sort((p, q) => p.z + p.h - (q.z + q.h));
  return parts
    .map((p) => {
      const stroke = shade(p.color, 0.7);
      if (p.shape === "ellipse")
        return `<ellipse cx="${p.x}" cy="${p.y}" rx="${p.w / 2}" ry="${p.d / 2}" fill="${p.color}" stroke="${stroke}" stroke-width="1"/>`;
      return `<rect x="${p.x - p.w / 2}" y="${p.y - p.d / 2}" width="${p.w}" height="${p.d}" rx="${p.radius ?? 0}" fill="${p.color}" stroke="${stroke}" stroke-width="1"/>`;
    })
    .join("");
}

/** Front elevation (x horizontal, height vertical, ground at 0) — front-most parts drawn last. */
function assetFrontSvg(asset: Asset): string {
  const parts = [...asset.parts].sort((p, q) => p.y - p.d / 2 - (q.y - q.d / 2));
  return parts
    .map((p) => {
      const top = -(p.z + p.h);
      const stroke = shade(p.color, 0.7);
      if (p.shape === "ellipse" && p.h > 10)
        return `<rect x="${p.x - p.w / 2}" y="${top}" width="${p.w}" height="${p.h}" rx="${Math.min(p.w, p.h) / 2}" fill="${p.color}" stroke="${stroke}"/>`;
      return `<rect x="${p.x - p.w / 2}" y="${top}" width="${p.w}" height="${Math.max(p.h, 1)}" rx="${Math.min(p.radius ?? 0, p.h / 2)}" fill="${p.color}" stroke="${stroke}"/>`;
    })
    .join("");
}

/** r2 / r21: asset thumbnail — top view (left) and front view (right). */
export function renderAssetSvg(asset: Asset, size = 320): string {
  const pad = 10;
  const half = size / 2;
  const sTop = Math.min((half - 2 * pad) / asset.w, (size - 50) / asset.d);
  const sFront = Math.min((half - 2 * pad) / asset.w, (size - 50) / Math.max(asset.h, 1));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size * 0.75}" viewBox="0 0 ${size} ${size * 0.75}">
<rect width="100%" height="100%" fill="#fbfaf7"/>
<line x1="${half}" y1="8" x2="${half}" y2="${size * 0.75 - 8}" stroke="#ddd"/>
<text x="${half / 2}" y="16" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#888" text-anchor="middle">top view</text>
<text x="${half * 1.5}" y="16" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#888" text-anchor="middle">front view</text>
<g transform="translate(${half / 2} ${size * 0.4}) scale(${sTop})">${assetTopSvg(asset)}</g>
<line x1="${half + pad}" y1="${size * 0.65}" x2="${size - pad}" y2="${size * 0.65}" stroke="#bbb"/>
<g transform="translate(${half * 1.5} ${size * 0.65}) scale(${sFront})">${assetFrontSvg(asset)}</g>
<text x="${size / 2}" y="${size * 0.75 - 6}" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="#999" text-anchor="middle">${asset.w}×${asset.d}×${asset.h} cm</text>
</svg>`;
}

/** SVG for one placed object in room coordinates. */
export function objectSvg(o: SceneObject, opts: { ghost?: boolean; tag?: boolean } = {}): string {
  const tf = `translate(${o.x} ${o.y}) rotate(${o.rotation})`;
  let inner: string;
  if (o.placeholder) {
    const { w, d, label } = o.placeholder;
    inner = `<rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" fill="#fff6d6" fill-opacity="0.85" stroke="#d08a00" stroke-width="2" stroke-dasharray="6 4"/>
<line x1="${-w / 2}" y1="${-d / 2}" x2="${w / 2}" y2="${-d / 2}" stroke="#d08a00" stroke-width="4"/>`;
    // short tag only (ref + category); full descriptions travel as records next to the image
    const short = `${label.split(":")[0]} ${o.placeholder.category}`;
    const ty = o.placeholder.category === "rugs" ? o.y + d / 2 - 8 : o.y + 4;
    const text = `<text x="${o.x}" y="${ty}" font-family="Helvetica, Arial, sans-serif" font-size="11" font-weight="bold" fill="#7a5200" text-anchor="middle">${esc(short)}</text>`;
    return `<g transform="${tf}">${inner}</g>${text}`;
  }
  const asset = ASSET_BY_ID[o.assetId];
  inner = asset ? assetTopSvg(asset) : `<rect x="-20" y="-20" width="40" height="40" fill="#ccc"/>`;
  const g = `<g transform="${tf}"${opts.ghost ? ` opacity="0.9"` : ""}>${inner}${
    opts.ghost && asset ? `<rect x="${-asset.w / 2 - 3}" y="${-asset.d / 2 - 3}" width="${asset.w + 6}" height="${asset.d + 6}" fill="none" stroke="#1b7fd1" stroke-width="2" stroke-dasharray="5 3"/>` : ""
  }</g>`;
  if (!opts.tag) return g;
  return `${g}<g><rect x="${o.x - 13}" y="${o.y - 9}" width="26" height="16" rx="4" fill="#222" fill-opacity="0.75"/><text x="${o.x}" y="${o.y + 3}" font-family="Helvetica, Arial, sans-serif" font-size="10" font-weight="bold" fill="#fff" text-anchor="middle">${esc(o.id)}</text></g>`;
}

function sortForDraw(objects: SceneObject[]): SceneObject[] {
  const h = (o: SceneObject) => (o.placeholder ? (o.placeholder.category === "rugs" ? 0 : 50) : o.assetId && ASSET_BY_ID[o.assetId]?.category === "rugs" ? 0 : ASSET_BY_ID[o.assetId]?.h ?? 50);
  return [...objects].sort((a, b) => h(a) - h(b));
}

/** Room background: floor, grid every 50 cm, walls, compass labels. */
export function roomBackgroundSvg(scene: Pick<Scene, "width" | "depth">): string {
  const lines: string[] = [];
  for (let x = 50; x < scene.width; x += 50) lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${scene.depth}" stroke="#e7e1d6" stroke-width="${x % 100 ? 0.5 : 1}"/>`);
  for (let y = 50; y < scene.depth; y += 50) lines.push(`<line x1="0" y1="${y}" x2="${scene.width}" y2="${y}" stroke="#e7e1d6" stroke-width="${y % 100 ? 0.5 : 1}"/>`);
  return `<rect x="0" y="0" width="${scene.width}" height="${scene.depth}" fill="#f6f1e7"/>${lines.join("")}<rect x="-6" y="-6" width="${scene.width + 12}" height="${scene.depth + 12}" fill="none" stroke="#444" stroke-width="12"/>`;
}

/** r7 / r10: top-down render of a room for models and thumbnails. */
export function renderSceneSvg(scene: Scene, opts: { tags?: boolean; title?: string } = {}): string {
  const m = 40;
  const W = scene.width + 2 * m, H = scene.depth + 2 * m + (opts.title ? 24 : 0);
  const top = opts.title ? 24 : 0;
  const objs = sortForDraw(scene.objects).map((o) => objectSvg(o, { tag: opts.tags, ghost: o.fromProposal })).join("");
  const label = (x: number, y: number, t: string) =>
    `<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#666" text-anchor="middle">${t}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2}" height="${H * 2}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#ffffff"/>
${opts.title ? `<text x="${W / 2}" y="17" font-family="Helvetica, Arial, sans-serif" font-size="14" font-weight="bold" fill="#333" text-anchor="middle">${esc(opts.title)}</text>` : ""}
<g transform="translate(${m} ${m + top})">
${roomBackgroundSvg(scene)}${objs}
${label(scene.width / 2, -16, `NORTH wall (y=0) — room ${scene.width}×${scene.depth} cm`)}
${label(scene.width / 2, scene.depth + 28, "SOUTH wall")}
<text x="-24" y="${scene.depth / 2}" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#666" text-anchor="middle" transform="rotate(-90 -24 ${scene.depth / 2})">WEST (x=0)</text>
<text x="${scene.width + 24}" y="${scene.depth / 2}" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#666" text-anchor="middle" transform="rotate(90 ${scene.width + 24} ${scene.depth / 2})">EAST</text>
</g></svg>`;
}
