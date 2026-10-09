import { describe, expect, it } from 'vitest';
import { tool1SelectSection, tool2Compose } from './pipeline';
import { composeImageSvg, normalizePlacement, sanitizeSvgFragment } from '../shared/compose';
import { findViolations, defaultSettings } from '../shared/rules';
import { heritageKnowledge, heritageTaxonomy } from '../shared/heritage';
import { historicalScenes } from '../shared/scenes';
import { DIAOLOU_GROUP } from '../shared/diaolou';
import { extractJson } from './llm';
import type { TaxonomyNode } from '../shared/types';

describe('tool_1 select', () => {
  it('returns section content and its historical scene', () => {
    const r = tool1SelectSection('bandits-floods');
    expect(r.sectionContent).toMatch(/bandit/i);
    expect(r.historicalScene.id).toBe('night-watch');
  });
  it('every taxonomy leaf resolves to a section with a scene', () => {
    const leaves = (n: TaxonomyNode): string[] => (n.sectionId ? [n.sectionId] : (n.children ?? []).flatMap(leaves));
    for (const id of leaves(heritageTaxonomy)) expect(() => tool1SelectSection(id)).not.toThrow();
    expect(heritageKnowledge.every((s) => historicalScenes.some((h) => h.id === s.sceneId))).toBe(true);
  });
});

describe('authenticity enforcement', () => {
  it('detects forbidden terms', () => {
    expect(findViolations('A pagoda in the desert')).toEqual(['R2: pagoda', 'R4: desert']);
    expect(findViolations('A diaolou above paddy fields at sunset')).toEqual([]);
  });
  it('tool_2 compose refuses unconfirmed or violating prompts', () => {
    expect(() => tool2Compose({ prompt: 'x', settings: defaultSettings, confirmed: false })).toThrow();
    expect(() => tool2Compose({ prompt: 'a castle', settings: defaultSettings, confirmed: true })).toThrow(/R2/);
    const r = tool2Compose({ prompt: 'A diaolou at dusk', settings: defaultSettings, confirmed: true, count: 9 });
    expect(r.count).toBe(4);
    expect(r.seeds).toHaveLength(4);
  });
});

describe('image composition', () => {
  it('sanitises model SVG and always contains the unaltered tower', () => {
    const svg = composeImageSvg({
      background: '<rect width="10" height="10" onclick="x()"/><script>alert(1)</script><image href="http://evil"/>',
      foreground: '<g id="diaolou"></g>',
      tower: { x: 5000, y: 10, scale: 9, tint: 'red', tintStrength: 3 },
    });
    expect(svg).not.toMatch(/script|onclick|evil/);
    expect(svg).toContain(DIAOLOU_GROUP);
    expect(svg.match(/id="diaolou"/g)).toHaveLength(1);
    const p = normalizePlacement({ x: 5000, scale: 9, tintStrength: 3 });
    expect(p.scale).toBeLessThanOrEqual(1.15);
    expect(p.tintStrength).toBeLessThanOrEqual(0.5);
  });
  it('strips external url() references', () => {
    expect(sanitizeSvgFragment('<rect fill="url(http://x)"/><rect fill="url(#g)"/>')).toBe('<rect fill="none"/><rect fill="url(#g)"/>');
  });
});

describe('extractJson', () => {
  it('parses fenced JSON', () => {
    expect(extractJson('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
