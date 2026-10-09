// Part of tool_4 translate: screen-space label decluttering for the concept canvas.
// Words start at their projected pixel positions; overlapping label boxes are pushed apart
// while a spring keeps each label near its projected position.

export interface LabelBox {
  id: string;
  x: number; // target (projected) position
  y: number;
  w: number;
  h: number;
}

export function declutter(boxes: LabelBox[], iterations = 300, spring = 0.03): Map<string, { x: number; y: number }> {
  const n = boxes.length;
  const x = Float64Array.from(boxes, (b) => b.x);
  const y = Float64Array.from(boxes, (b) => b.y);
  const order = boxes.map((_, i) => i);
  for (let it = 0; it < iterations; it++) {
    let moved = 0;
    order.sort((a, b) => x[a] - x[b]);
    for (let oi = 0; oi < n; oi++) {
      const i = order[oi];
      for (let oj = oi + 1; oj < n; oj++) {
        const j = order[oj];
        const dx = x[j] - x[i];
        const ox = (boxes[i].w + boxes[j].w) / 2 - Math.abs(dx);
        if (dx > (boxes[i].w + 400) / 2) break;
        if (ox <= 0) continue;
        const dy = y[j] - y[i];
        const oy = (boxes[i].h + boxes[j].h) / 2 - Math.abs(dy);
        if (oy <= 0) continue;
        moved++;
        // resolve along the axis of least overlap (vertical moves preferred: labels are wide)
        if (oy < ox * 1.5) {
          const s = (dy >= 0 ? 1 : -1) * (oy / 2 + 0.1);
          y[i] -= s;
          y[j] += s;
        } else {
          const s = (dx >= 0 ? 1 : -1) * (ox / 2 + 0.1);
          x[i] -= s;
          x[j] += s;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      x[i] += (boxes[i].x - x[i]) * spring;
      y[i] += (boxes[i].y - y[i]) * spring;
    }
    if (!moved) break;
  }
  return new Map(boxes.map((b, i) => [b.id, { x: x[i], y: y[i] }]));
}
