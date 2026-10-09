import { describe, expect, it } from 'vitest';
import {
  sanitizeSvg,
  validateCharts,
  validateHighlights,
  validateStory,
  validateStyle,
  validateUnits,
} from '../server/validate';
import { evaluateLayouts, generateBlueprints, TEMPLATES, type LayoutContent } from '../shared/layout';
import { composeInfographic, exportSvg } from '../shared/compose';
import { parseJson } from '../server/llm';

const content: LayoutContent = {
  story_pieces: [
    { id: 'p1', title: 'Record growth', text: 'Renewables grew 50% in 2023.' },
    { id: 'p2', title: 'Solar leads', text: 'Solar was three quarters of additions.' },
    { id: 'p3', title: 'Gap', text: 'Developing economies got 15% of investment.' },
  ],
  story_links: { edges: [{ from: 'p1', to: 'p2', relation: 'then' }, { from: 'p2', to: 'p3', relation: 'contrasts with' }] },
  story_units: [
    { id: 'u1', pieceId: 'p1', text: 'Capacity additions grew by 50% in 2023.' },
    { id: 'u2', pieceId: 'p1', text: 'About 510 GW were added.' },
    { id: 'u3', pieceId: 'p2', text: 'Solar PV made up 75% of additions.' },
    { id: 'u4', pieceId: 'p3', text: 'Only 15% of clean energy investment went to developing economies.' },
  ],
  insight_labels: [
    { unitId: 'u1', label: 'trend' },
    { unitId: 'u2', label: 'value' },
    { unitId: 'u3', label: 'proportion' },
    { unitId: 'u4', label: 'proportion' },
  ],
  highlights: [{ unitId: 'u1', text: '50%' }, { unitId: 'u3', text: '75%' }],
  charts: [{ unitId: 'u3', type: 'pie', title: 'Share of additions', data: [{ label: 'Solar', value: 75 }, { label: 'Other', value: 25 }], valueSuffix: '%' }],
  icons: [{ unitId: 'u3', keyword: 'sun', svg: '<circle cx="32" cy="32" r="12" fill="currentColor"/>' }],
  style: {
    name: 'Fresh',
    title: 'Renewables boom',
    palette: ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#94a3b8'],
    background: '#ffffff',
    textColor: '#111827',
    fontFamily: 'Inter, sans-serif',
    titleFont: 'Inter, sans-serif',
    iconStyle: 'flat',
    cornerRadius: 8,
  },
};

describe('validators (constraints enforced where representations are produced)', () => {
  it('renumbers pieces and drops links to unknown pieces', () => {
    const r = validateStory({
      story_pieces: [{ id: 'a', title: 'A', text: 'x' }, { id: 'b', title: 'B', text: 'y' }],
      story_links: [{ from: 'a', to: 'b', relation: 'then' }, { from: 'a', to: 'zz' }],
    });
    expect(r.story_pieces.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(r.story_links.edges).toEqual([{ from: 'p1', to: 'p2', relation: 'then' }]);
  });
  it('maps unknown insight labels to "other" and drops units with bad pieceId', () => {
    const r = validateUnits(
      { story_units: [{ pieceId: 'p1', text: 'x', insight_label: 'weird' }, { pieceId: 'nope', text: 'y', insight_label: 'value' }] },
      content.story_pieces,
    );
    expect(r.story_units).toHaveLength(1);
    expect(r.insight_labels[0].label).toBe('other');
  });
  it('keeps only highlights that are spans of the unit text', () => {
    const r = validateHighlights({ highlights: [{ unitId: 'u1', text: '50%' }, { unitId: 'u2', text: 'invented' }] }, content.story_units);
    expect(r).toEqual([{ unitId: 'u1', text: '50%' }]);
  });
  it('rejects charts with invalid types or data', () => {
    const r = validateCharts(
      {
        charts: [
          { unitId: 'u1', type: 'radar', data: [{ label: 'a', value: 1 }] },
          { unitId: 'u2', type: 'number', data: [{ label: 'GW', value: '510' }] },
          { unitId: 'u3', type: 'pie', data: [{ label: 'x', value: 1 }] },
        ],
      },
      content.story_units,
    );
    expect(r.map((c) => c.unitId)).toEqual(['u2']);
  });
  it('requires hex colours in style and constrains fonts', () => {
    expect(() => validateStyle({ name: 'n', title: 't', palette: ['red'], background: '#fff', textColor: '#000' })).toThrow();
    const s = validateStyle({
      name: 'n',
      title: 't',
      palette: ['#111111', '#222222', '#333333', '#444444', '#555555'],
      background: '#ffffff',
      textColor: '#000000',
      titleFontIndex: 99,
      bodyFontIndex: 1,
      iconStyle: 'neon',
    });
    expect(s.iconStyle).toBe('flat');
    expect(s.fontFamily).toContain('Georgia');
  });
  it('sanitizes SVG icons', () => {
    const s = sanitizeSvg('<svg viewBox="0 0 64 64"><script>alert(1)</script><path d="M0 0" onclick="x()"/><text>hi</text><image href="http://x"/></svg>');
    expect(s).not.toMatch(/script|onclick|<text|image|href/);
    expect(s).toContain('<path');
  });
  it('parses JSON wrapped in prose or fences', () => {
    expect(parseJson('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe('process 5: layout tools', () => {
  it('tool_1 ranks every template', () => {
    const r = evaluateLayouts(content);
    expect(r).toHaveLength(TEMPLATES.length);
    expect(r[0].score).toBeGreaterThanOrEqual(r[r.length - 1].score);
  });
  it('tool_2 makes blueprints whose unit regions do not overlap', () => {
    const bps = generateBlueprints(content, evaluateLayouts(content), TEMPLATES.length);
    for (const bp of bps) {
      const units = bp.regions.filter((r) => r.kind === 'unit');
      expect(units).toHaveLength(content.story_units.length);
      for (const a of units)
        for (const b of units) {
          if (a === b) continue;
          const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
          expect(overlap, `${bp.templateId}: ${a.id} overlaps ${b.id}`).toBe(false);
        }
      for (const r of bp.regions) expect(r.y + r.h).toBeLessThanOrEqual(bp.height);
    }
  });
});

describe('process 6: compose and export', () => {
  it('composes all content into an SVG', () => {
    const [bp] = generateBlueprints(content, evaluateLayouts(content));
    const info = composeInfographic(bp, content);
    const svg = exportSvg(info);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Renewables boom');
    expect(svg).toContain('75%');
    expect(info.elements.some((e) => e.type === 'icon')).toBe(true);
    expect(info.elements.some((e) => e.type === 'chart')).toBe(true);
  });
});
