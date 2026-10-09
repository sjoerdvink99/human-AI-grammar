// tool_3 compose: deterministic slide and deck composition (SVG, 1280×720).
import type { Perspective, SlideKind } from "../shared/types.ts";

const W = 1280;
const H = 720;
const PALETTE = { bg: "#fbfaf7", ink: "#1d2433", muted: "#5b6474", accent: "#2f5bd3", soft: "#e8eefc" };
const THEME_COLORS = ["#2f5bd3", "#d9822b", "#2e9e6a", "#a44cc2", "#c94b4b", "#3a9bb5"];

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Greedy word wrap by approximate character budget. */
export function wrap(text: string, maxChars: number, maxLines = Infinity): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars && line) {
      lines.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    cut[maxLines - 1] = cut[maxLines - 1].replace(/\s*\S*$/, "") + " …";
    return cut;
  }
  return lines;
}

const textBlock = (lines: string[], x: number, y: number, size: number, lh: number, fill: string, weight = 400) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${lines
    .map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : lh}">${esc(l)}</tspan>`)
    .join("")}</text>`;

const toDataUri = (svg: string) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
export const svgDataUri = toDataUri;

function frame(inner: string, footer: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Inter, Helvetica, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="${PALETTE.bg}"/>
<rect x="0" y="0" width="12" height="${H}" fill="${PALETTE.accent}"/>
${inner}
<text x="64" y="${H - 32}" font-size="16" fill="${PALETTE.muted}">${esc(footer)}</text>
</svg>`;
}

/** slide_1 / slide_2: perspective + illustration → slide. */
export function composeSlide(p: Perspective, illustrationSvg: string, kind: SlideKind, label: string): string {
  const left = 64;
  const colChars = 44;
  let body = "";
  let y = 96;
  const heading = kind === "overview" ? p.title : kind === "themes" ? "Research thrusts" : "Where this goes next";
  const hLines = wrap(heading, 30, 2);
  body += textBlock(hLines, left, y + 20, 44, 52, PALETTE.ink, 700);
  y += 20 + hLines.length * 52 + 8;

  if (kind === "overview") {
    const ol = wrap(p.oneLiner, colChars, 3);
    body += textBlock(ol, left, y + 10, 26, 36, PALETTE.accent, 600);
    y += ol.length * 36 + 30;
    body += textBlock(wrap(p.narrative, 64, 9), left, y, 18, 27, PALETTE.muted);
  } else if (kind === "themes") {
    p.themes.slice(0, 4).forEach((t, i) => {
      const c = THEME_COLORS[i % THEME_COLORS.length];
      const nameLines = wrap(t.name, 40, 2);
      const descLines = wrap(t.description, 62, 2);
      const h = nameLines.length * 30 + descLines.length * 23 + 8;
      body += `<rect x="${left}" y="${y - 4}" width="8" height="${h}" rx="4" fill="${c}"/>`;
      body += textBlock(nameLines, left + 24, y + 18, 24, 30, PALETTE.ink, 700);
      body += textBlock(descLines, left + 24, y + 18 + nameLines.length * 30 - 2, 17, 23, PALETTE.muted);
      y += h + 26;
    });
  } else {
    body += textBlock(wrap(p.oneLiner, 56, 2), left, y + 6, 20, 28, PALETTE.muted);
    y += 80;
    p.futureDirections.slice(0, 4).forEach((f, i) => {
      body += `<circle cx="${left + 16}" cy="${y + 4}" r="16" fill="${PALETTE.soft}"/><text x="${left + 16}" y="${y + 11}" font-size="18" font-weight="700" text-anchor="middle" fill="${PALETTE.accent}">${i + 1}</text>`;
      const lines = wrap(f, 52, 2);
      body += textBlock(lines, left + 48, y + 11, 22, 28, PALETTE.ink, 500);
      y += 36 + lines.length * 28;
    });
  }
  body += `<rect x="${W - 600}" y="100" width="540" height="540" rx="24" fill="#ffffff" stroke="#e4e2dc"/>`;
  body += `<image x="${W - 590}" y="110" width="520" height="520" href="${toDataUri(illustrationSvg)}"/>`;
  return frame(body, label);
}

/** slide_3: confirmed rationale → slide (built only from rationale_1, as in the design). */
export function composeRationaleSlide(rationale: string, label: string): string {
  let body = textBlock(["Why these threads belong together"], 64, 116, 44, 52, PALETTE.ink, 700);
  body += `<text x="64" y="300" font-size="160" font-family="Georgia, serif" fill="${PALETTE.accent}" opacity="0.25">\u201C</text>`;
  const sentences = rationale.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [rationale];
  let y = 250;
  sentences.slice(0, 6).forEach((sent, i) => {
    const lines = wrap(sent.trim(), 70, 3);
    body += textBlock(lines, 150, y, 26, 36, i === 0 ? PALETTE.ink : PALETTE.muted, i === 0 ? 600 : 400);
    y += lines.length * 36 + 18;
  });
  return frame(body, label);
}

/** slide_deck_1: chosen slides → standalone HTML deck. */
export function composeDeck(title: string, slides: string[]): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{margin:0;background:#222;font-family:sans-serif}
section{width:100vw;height:100vh;display:flex;align-items:center;justify-content:center;page-break-after:always;scroll-snap-align:start}
html{scroll-snap-type:y mandatory}
section svg{max-width:96vw;max-height:94vh;width:auto;height:auto;box-shadow:0 4px 30px #0008}
@media print{@page{size:1280px 720px;margin:0}body{background:#fff}section{width:1280px;height:720px}section svg{box-shadow:none;max-width:none;max-height:none}}
</style></head><body>
${slides.map((s) => `<section>${s}</section>`).join("\n")}
<script>document.addEventListener('keydown',e=>{const s=[...document.querySelectorAll('section')];const i=Math.round(scrollY/innerHeight);if(['ArrowRight','ArrowDown',' ','PageDown'].includes(e.key)){e.preventDefault();s[Math.min(i+1,s.length-1)].scrollIntoView()}if(['ArrowLeft','ArrowUp','PageUp'].includes(e.key)){e.preventDefault();s[Math.max(i-1,0)].scrollIntoView()}})</script>
</body></html>`;
}
