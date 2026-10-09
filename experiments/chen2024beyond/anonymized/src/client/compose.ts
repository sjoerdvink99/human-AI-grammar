// Renders r17 (the human's composition) into a single SVG.
import type { Composition, Illustration } from "../shared/types";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const uri = (svg: string) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;

function wrap(text: string, max = 44): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/)) {
    if ((cur + " " + w).trim().length > max) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

export function buildCompositionSvg(c: Composition, ills: Illustration[], palette: string[]): string {
  const W = 400, H = 300, CAP = 64, GAP = 16, PAD = 24, TITLE = 56;
  const items = c.items.map((it) => ({ ...it, ill: ills.find((x) => x.id === it.illustrationId) })).filter((x) => x.ill?.svg);
  const cols = c.layout === "row" ? Math.max(1, items.length) : c.layout === "grid2" ? Math.min(2, Math.max(1, items.length)) : 1;
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const width = PAD * 2 + cols * W + (cols - 1) * GAP;
  const height = PAD * 2 + TITLE + rows * (H + CAP) + (rows - 1) * GAP;
  const accent = palette[0] ?? "#264653";
  const parts = items.map((it, i) => {
    const x = PAD + (i % cols) * (W + GAP);
    const y = PAD + TITLE + Math.floor(i / cols) * (H + CAP + GAP);
    const cap = wrap(it.caption).map((l, k) => `<text x="${x + 10}" y="${y + H + 22 + k * 18}" font-size="15" font-family="Helvetica, Arial, sans-serif" fill="#222">${esc(l)}</text>`).join("");
    return `<rect x="${x}" y="${y}" width="${W}" height="${H + CAP}" fill="#fff" stroke="#222" stroke-width="3"/>` +
      `<image x="${x}" y="${y}" width="${W}" height="${H}" href="${uri(it.ill!.svg)}" preserveAspectRatio="xMidYMid meet"/>` +
      `<line x1="${x}" y1="${y + H}" x2="${x + W}" y2="${y + H}" stroke="#222" stroke-width="2"/>` +
      `<text x="${x + W - 12}" y="${y + 22}" font-size="13" text-anchor="end" font-family="Helvetica, Arial, sans-serif" fill="${accent}" font-weight="bold">${i + 1}</text>` + cap;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="100%" height="100%" fill="#faf7f0"/>` +
    `<text x="${PAD}" y="${PAD + 32}" font-size="28" font-weight="bold" font-family="Helvetica, Arial, sans-serif" fill="${accent}">${esc(c.title)}</text>` +
    parts.join("") + `</svg>`;
}
