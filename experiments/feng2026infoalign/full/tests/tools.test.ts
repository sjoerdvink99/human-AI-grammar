import { describe, expect, it } from 'vitest';
import type { ChartSpec, StoryLink, StoryPiece, StoryUnit, Style } from '../shared/types.ts';
import { sanitizeSvg, validateCharts, validateHighlights, validatePieces, validateStyle, validateUnits } from '../shared/validate.ts';
import { scoreLayouts } from '../src/tools/layoutScoring.ts';
import { generateBlueprints } from '../src/tools/layoutOptimizer.ts';
import { composeInfographic } from '../src/tools/compose.ts';
import { exportSvg } from '../src/tools/render.ts';
import { approxMeasure, wrap } from '../src/tools/text.ts';

const pieces: StoryPiece[] = [
  { id: 'p1', title: 'Background', summary: 'Why it started' },
  { id: 'p2', title: 'Growth', summary: 'Network grew' },
  { id: 'p3', title: 'Impact', summary: 'Safety and business' },
  { id: 'p4', title: 'Next steps', summary: 'Close gaps' },
];
const units: StoryUnit[] = [
  { id: 'p1u1', pieceId: 'p1', text: 'Only 2% of commuters cycled in 2019.', label: 'value' },
  { id: 'p2u1', pieceId: 'p2', text: 'The network grew from 12 km to 104 km.', label: 'trend' },
  { id: 'p3u1', pieceId: 'p3', text: 'Serious injuries fell by 38%.', label: 'value' },
  { id: 'p4u1', pieceId: 'p4', text: 'Closing gaps would cost $21 million.', label: 'value' },
];
const style: Style = validateStyle({});
const charts: ChartSpec[] = [{ unitId: 'p2u1', type: 'line', title: 'Network', unit: 'km', data: [{ label: '2019', value: 12 }, { label: '2023', value: 104 }] }];

describe('validators', () => {
  it('remaps piece ids and drops invalid links', () => {
    const r = validatePieces({
      pieces: [{ id: 'a', title: 'A', summary: '' }, { id: 'b', title: 'B', summary: '' }],
      links: [{ from: 'a', to: 'b', relation: 'cause' }, { from: 'a', to: 'zzz', relation: 'cause' }, { from: 'a', to: 'b', relation: 'bogus' }],
    });
    expect(r.pieces.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(r.links).toEqual([{ from: 'p1', to: 'p2', relation: 'cause' }]);
  });
  it('forces insight labels into the fixed set', () => {
    const u = validateUnits({ units: [{ pieceId: 'p1', text: 'x', label: 'weird' }] }, pieces);
    expect(u[0].label).toBe('qualitative');
  });
  it('keeps only highlights that occur verbatim in the unit', () => {
    const h = validateHighlights({ highlights: [{ unitId: 'p3u1', phrase: 'fell by 38%' }, { unitId: 'p3u1', phrase: 'rose by 50%' }] }, units);
    expect(h).toEqual([{ unitId: 'p3u1', phrase: 'fell by 38%' }]);
  });
  it('rejects charts for units without numbers or with ungrounded values', () => {
    const c = validateCharts(
      {
        charts: [
          { unitId: 'p2u1', type: 'line', title: '', unit: 'km', data: [{ label: '2019', value: 12 }, { label: '2023', value: 104 }] },
          { unitId: 'p3u1', type: 'bar', title: '', unit: '%', data: [{ label: 'x', value: 77 }] },
        ],
      },
      units,
    );
    expect(c.map((x) => x.unitId)).toEqual(['p2u1']);
  });
  it('sanitizes SVG', () => {
    const s = sanitizeSvg('<svg width="10" onload="x()"><script>alert(1)</script><circle r="3"/></svg>')!;
    expect(s).not.toMatch(/script|onload|width=/);
    expect(s).toMatch(/viewBox/);
  });
});

describe('tool_1 scoreLayouts', () => {
  it('ranks timeline first for a sequence chain', () => {
    const links: StoryLink[] = [
      { from: 'p1', to: 'p2', relation: 'sequence' },
      { from: 'p2', to: 'p3', relation: 'sequence' },
      { from: 'p3', to: 'p4', relation: 'sequence' },
    ];
    const r = scoreLayouts({ pieces, links, units, charts });
    expect(r).toHaveLength(6);
    expect(r[0].layout).toBe('timeline');
  });
  it('ranks comparison high for contrast', () => {
    const links: StoryLink[] = [{ from: 'p1', to: 'p3', relation: 'contrast' }, { from: 'p2', to: 'p4', relation: 'contrast' }];
    expect(scoreLayouts({ pieces, links, units, charts })[0].layout).toBe('comparison');
  });
});

describe('tool_2 generateBlueprints + tool_3', () => {
  const links: StoryLink[] = [{ from: 'p1', to: 'p2', relation: 'cause' }, { from: 'p1', to: 'p3', relation: 'elaboration' }, { from: 'p1', to: 'p4', relation: 'elaboration' }];
  const rankings = scoreLayouts({ pieces, links, units, charts });
  const bps = generateBlueprints({ title: 'Bike lanes pay off', pieces, links, units, charts, style, rankings, measure: approxMeasure });

  it('makes one blueprint per layout placing every piece, unit and chart', () => {
    expect(bps).toHaveLength(6);
    for (const bp of bps) {
      expect(bp.elements.filter((e) => e.kind === 'piece')).toHaveLength(4);
      expect(bp.elements.filter((e) => e.kind === 'unit')).toHaveLength(4);
      expect(bp.elements.filter((e) => e.kind === 'chart')).toHaveLength(1);
      const cards = bp.elements.filter((e) => e.kind === 'piece');
      for (let i = 0; i < cards.length; i++)
        for (let j = i + 1; j < cards.length; j++) {
          const a = cards[i], b = cards[j];
          const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
          expect(overlap, `${bp.layout}: ${a.ref} overlaps ${b.ref}`).toBe(false);
        }
      for (const e of bp.elements) {
        expect(e.x).toBeGreaterThanOrEqual(0);
        expect(e.x + e.w).toBeLessThanOrEqual(bp.width);
        expect(e.y + e.h).toBeLessThanOrEqual(bp.height);
      }
    }
  });

  it('composes and exports a standalone SVG', () => {
    const info = composeInfographic({ blueprint: bps[0], title: 'Bike lanes pay off', pieces, units, highlights: [{ unitId: 'p3u1', phrase: '38%' }], charts, icons: [], style });
    const svg = exportSvg(info, approxMeasure);
    expect(svg).toMatch(/^<\?xml/);
    expect(svg).toContain('Bike lanes pay off');
    expect(svg).toContain('font-weight="700"'); // highlight tspan
    expect(svg).toContain('<polyline'); // line chart
  });
});

describe('text wrap', () => {
  it('wraps and keeps highlight segments', () => {
    const lines = wrap('Serious injuries fell by 38% between 2019 and 2023', ['38%'], 120, 14, 'Inter', 400, approxMeasure);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.flat().some((s) => s.hl && s.text === '38%')).toBe(true);
  });
});
