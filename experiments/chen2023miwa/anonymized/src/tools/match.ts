// tool_1 match: r8 selected sentence (+ r5 marks / r1 geometry) -> r9 regions in r1.
// tool_1 translate (P2): r9 regions -> r10 highlighted visual is rendered by SourceChart.
import type { MarkRow, Region, Sentence } from '../types';

/** Measures an axis of the rendered source chart (r1) in its own coordinates. */
export type AxisMeasure = (axis: 'x' | 'y') => Region | null;

const PAD = 2;

function markRegion(m: MarkRow): Region {
  if (m.tag === 'vertex') return { x: m.cx - 4, y: m.cy - 4, width: 8, height: 8 };
  return { x: m.x - PAD, y: m.y - PAD, width: m.width + 2 * PAD, height: m.height + 2 * PAD };
}

export function matchSentence(sentence: Sentence, marks: MarkRow[], size: { width: number; height: number }, measureAxis: AxisMeasure): Region[] {
  const t = sentence.target;
  switch (t.kind) {
    case 'canvas':
      return [{ x: 0, y: 0, width: size.width, height: size.height, label: 'canvas' }];
    case 'marks':
      return marks.map(markRegion);
    case 'value':
      return marks.filter((m) => m.datum[t.field] === t.value).map((m) => ({ ...markRegion(m), label: t.value }));
    case 'axis': {
      const r = measureAxis(t.axis);
      return r ? [{ ...r, label: `${t.axis} axis` }] : [];
    }
    case 'channel': {
      const regions = marks.map(markRegion);
      if (t.channel === 'x' || t.channel === 'y') {
        const r = measureAxis(t.channel);
        if (r) regions.push({ ...r, label: `${t.channel} axis` });
      }
      return regions;
    }
  }
}
