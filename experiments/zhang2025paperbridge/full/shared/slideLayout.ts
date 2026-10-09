// Geometry of a slide (in inches on a 13.333 × 7.5 widescreen slide), shared by the HTML preview
// and the PowerPoint builder so the preview matches the exported deck.
import type { Framework, Slide } from "./types.ts";

export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Connector {
  from: [number, number];
  to: [number, number];
  arrow: boolean;
}
export interface SlideLayout {
  title: Box;
  contribution?: Box;
  narration?: Box;
  illustration?: Box;
  clusters: Box[];
  connectors: Connector[];
}

const center = (b: Box): [number, number] => [b.x + b.w / 2, b.y + b.h / 2];

/** Point on the edge of box b in the direction of point p (for connector end points). */
function edgeToward(b: Box, p: [number, number]): [number, number] {
  const [cx, cy] = center(b);
  const dx = p[0] - cx;
  const dy = p[1] - cy;
  if (dx === 0 && dy === 0) return [cx, cy];
  const sx = Math.abs(dx) > 0 ? b.w / 2 / Math.abs(dx) : Infinity;
  const sy = Math.abs(dy) > 0 ? b.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return [cx + dx * s, cy + dy * s];
}

function link(a: Box, b: Box, arrow: boolean): Connector {
  return { from: edgeToward(a, center(b)), to: edgeToward(b, center(a)), arrow };
}

export function frameworkLayout(framework: Framework, n: number, area: Box): { clusters: Box[]; connectors: Connector[] } {
  const gap = 0.25;
  const clusters: Box[] = [];
  const connectors: Connector[] = [];
  if (n === 0) return { clusters, connectors };
  if (framework === "parallel" || framework === "linear") {
    const g = framework === "linear" ? 0.45 : gap;
    const w = (area.w - g * (n - 1)) / n;
    for (let i = 0; i < n; i++) clusters.push({ x: area.x + i * (w + g), y: area.y, w, h: area.h });
    if (framework === "linear") for (let i = 0; i + 1 < n; i++) connectors.push(link(clusters[i], clusters[i + 1], true));
  } else if (framework === "coordinate") {
    const coreW = area.w * 0.36;
    clusters.push({ x: area.x, y: area.y + area.h * 0.2, w: coreW, h: area.h * 0.6 });
    const m = n - 1;
    const sx = area.x + coreW + 0.7;
    const sw = area.w - coreW - 0.7;
    const sh = m ? (area.h - gap * (m - 1)) / m : 0;
    for (let i = 0; i < m; i++) {
      clusters.push({ x: sx, y: area.y + i * (sh + gap), w: sw, h: sh });
      connectors.push(link(clusters[0], clusters[i + 1], false));
    }
  } else {
    // circular: boxes on an ellipse, arrows around the ring
    const bw = Math.min(3.0, area.w / 2.6);
    const bh = Math.min(1.7, area.h / 2.6);
    const cx = area.x + area.w / 2;
    const cy = area.y + area.h / 2;
    const rx = (area.w - bw) / 2;
    const ry = (area.h - bh) / 2;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
      clusters.push({ x: cx + rx * Math.cos(a) - bw / 2, y: cy + ry * Math.sin(a) - bh / 2, w: bw, h: bh });
    }
    for (let i = 0; i < n; i++) connectors.push(link(clusters[i], clusters[(i + 1) % n], true));
  }
  return { clusters, connectors };
}

export function slideLayout(slide: Slide): SlideLayout {
  const title: Box = { x: 0.5, y: 0.3, w: SLIDE_W - 1, h: 0.75 };
  if (slide.kind === "rationale") {
    return {
      title,
      narration: { x: 0.9, y: 1.4, w: slide.illustrationSvg ? 7.6 : SLIDE_W - 1.8, h: 5.5 },
      illustration: slide.illustrationSvg ? { x: 8.9, y: 2.0, w: 3.9, h: 2.925 } : undefined,
      clusters: [],
      connectors: [],
    };
  }
  const hasIll = Boolean(slide.illustrationSvg);
  const area: Box = { x: 0.5, y: 2.35, w: hasIll ? 8.5 : SLIDE_W - 1, h: 4.8 };
  const { clusters, connectors } = frameworkLayout(slide.framework ?? "parallel", slide.clusters?.length ?? 0, area);
  return {
    title,
    contribution: { x: 0.5, y: 1.1, w: SLIDE_W - 1, h: 1.05 },
    illustration: hasIll ? { x: 9.3, y: 2.35, w: 3.55, h: 2.6625 } : undefined,
    clusters,
    connectors,
  };
}
