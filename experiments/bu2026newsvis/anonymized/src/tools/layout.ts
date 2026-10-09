// tool_6: extract bounding boxes of cut-outs (r29 → r30) and select placements in the frame (r30 → r31, r33 + r25 → r34).
import type { AnimatedChart, Box, Placement } from "../../shared/types";

export const FRAME_W = 1280;
export const FRAME_H = 720;

export function parseViewBox(svg: string): Box {
  const m = svg.match(/viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)\s*"/);
  if (m) return { x: +m[1], y: +m[2], width: +m[3], height: +m[4] };
  const w = svg.match(/<svg[^>]*\swidth="([\d.]+)/), h = svg.match(/<svg[^>]*\sheight="([\d.]+)/);
  return { x: 0, y: 0, width: w ? +w[1] : 800, height: h ? +h[1] : 600 };
}

/** [tool_6 extract] r29* → r30*: tight bounding box of the drawn content of each cut-out (browser geometry). */
export function tool6ExtractBoxes(svgs: string[]): Box[] {
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-10000px;top:0;width:800px;height:600px;visibility:hidden";
  document.body.appendChild(host);
  try {
    return svgs.map((svg) => {
      host.innerHTML = svg;
      const el = host.querySelector("svg") as SVGSVGElement | null;
      const vb = parseViewBox(svg);
      if (!el) return vb;
      try {
        const b = el.getBBox();
        if (!b.width || !b.height) return vb;
        // Clamp to the viewBox so stray off-canvas shapes do not dominate.
        const x = Math.max(vb.x, b.x), y = Math.max(vb.y, b.y);
        return { x, y, width: Math.min(vb.x + vb.width, b.x + b.width) - x, height: Math.min(vb.y + vb.height, b.y + b.height) - y };
      } catch {
        return vb;
      }
    });
  } finally {
    host.remove();
  }
}

function fit(box: Box, slot: Box, margin = 0.04): Placement {
  const vb = { x: box.x - box.width * margin, y: box.y - box.height * margin, width: box.width * (1 + 2 * margin), height: box.height * (1 + 2 * margin) };
  const scale = Math.min(slot.width / vb.width, slot.height / vb.height);
  const width = vb.width * scale, height = vb.height * scale;
  return { x: slot.x + (slot.width - width) / 2, y: slot.y + (slot.height - height) / 2, width, height, scale, viewBox: vb };
}

/** [tool_6 select] r30* → r31*: alternate the subject left/right so consecutive frames feel varied. */
export function tool6SelectPlacements(boxes: Box[]): Placement[] {
  return boxes.map((b, i) => {
    const left = i % 2 === 0;
    const slot: Box = { x: left ? 60 : 680, y: 70, width: 540, height: 580 };
    return fit(b, slot);
  });
}

export const CHART_SLOT: Box = { x: 80, y: 40, width: 1120, height: 520 };

/** [tool_6 select] r33 + r25 → r34*: per segment, the chart region to show (zoomed region for "zoom", whole chart otherwise). */
export function tool6SelectChartRegions(chart: AnimatedChart): Placement[] {
  const full: Box = { x: 0, y: 0, width: chart.width, height: chart.height };
  return chart.timeline.map((seg) => {
    if (seg.animation !== "zoom" || !seg.bounds) return fit(full, CHART_SLOT, 0);
    const aspect = CHART_SLOT.width / CHART_SLOT.height;
    const bw = seg.bounds.x2 - seg.bounds.x1, bh = seg.bounds.y2 - seg.bounds.y1;
    let w = Math.max(bw * 1.8, chart.width * 0.35), h = w / aspect;
    if (h < bh * 1.8) { h = bh * 1.8; w = h * aspect; }
    w = Math.min(w, chart.width); h = Math.min(h, chart.height);
    const cx = (seg.bounds.x1 + seg.bounds.x2) / 2, cy = (seg.bounds.y1 + seg.bounds.y2) / 2;
    const x = Math.min(Math.max(0, cx - w / 2), chart.width - w), y = Math.min(Math.max(0, cy - h / 2), chart.height - h);
    return fit({ x, y, width: w, height: h }, CHART_SLOT, 0);
  });
}
