import { describe, expect, it } from 'vitest';
import type { ChartSpec, Row } from './types';
import {
  assignSelectionKind, composeAnnotations, composeSuggestions, expandSegments, extractFacts,
  extractSegmentFacts, parseTags, selectFactTypes, selectRows, splitSentences, stripTags, translateFacts,
} from './tools';

const rows: Row[] = [];
for (const s of ['A', 'B']) {
  for (let i = 0; i < 30; i++) rows.push({ t: i, s, v: s === 'A' ? i * 2 + (i === 20 ? 30 : 0) : 50 - i });
}
const spec: ChartSpec = { title: 'test', xField: 't', yField: 'v', seriesField: 's', xType: 'quantitative', rows };
const full = { y0: -10, y1: 100 };

describe('process 1 tools', () => {
  it('assigns point / span / box', () => {
    expect(assignSelectionKind(spec, { x0: 5, x1: 5, ...full })).toBe('point');
    expect(assignSelectionKind(spec, { x0: 2, x1: 10, ...full })).toBe('span');
    expect(assignSelectionKind(spec, { x0: 2, x1: 10, y0: 0, y1: 10 })).toBe('box');
  });

  it('selects rows by kind', () => {
    expect(selectRows(spec, { x0: 5.2, x1: 5.2, ...full }, 'point')).toHaveLength(2);
    expect(selectRows(spec, { x0: 2, x1: 10, ...full }, 'span')).toHaveLength(18);
    const box = selectRows(spec, { x0: 2, x1: 10, y0: 0, y1: 10 }, 'box');
    expect(box.every((r) => Number(r.v) <= 10)).toBe(true);
  });

  it('runs select → extract → translate → compose end to end', () => {
    const brush = { x0: 0, x1: 29, ...full };
    const r = selectRows(spec, brush, 'span');
    const types = selectFactTypes(spec, r);
    expect(types).toEqual(expect.arrayContaining(['extreme', 'trend', 'change', 'comparison', 'outlier']));
    const facts = extractFacts(spec, r, types);
    const sents = translateFacts(facts, spec);
    expect(sents.every((s) => parseTags(s).length === 1)).toBe(true);
    const { anchors, annotations } = composeAnnotations(sents.join(' '), brush, 'i1');
    expect(annotations).toHaveLength(sents.length);
    expect(anchors.map((a) => a.id)).toEqual(annotations.map((a) => a.anchorId));
    expect(annotations.every((a) => !a.text.includes('⟦'))).toBe(true);
  });

  it('anchors untagged sentences at the brush centre', () => {
    const { anchors, annotations } = composeAnnotations('A plain remark.', { x0: 0, x1: 10, y0: 0, y1: 20 }, 'i');
    expect(annotations[0].factType).toBe('note');
    expect(anchors[0]).toMatchObject({ x: 5, y: 10 });
  });

  it('splits sentences keeping tags', () => {
    const s = splitSentences('One is 2.5 here. ⟦f1:value@1,2,;1,1⟧ Two. ⟦f2:value@3,4,A;3,3⟧');
    expect(s).toHaveLength(2);
    expect(stripTags(s[1])).toBe('Two.');
  });
});

describe('process 2 tools', () => {
  it('expands, extracts, translates and composes suggestions', () => {
    const brush = { x0: 0, x1: 8, ...full };
    const r = selectRows(spec, { ...brush }, 'box').filter((x) => x.s === 'A');
    const segs = expandSegments(spec, brush, r);
    expect(segs.length).toBeGreaterThan(0);
    const sents = translateFacts(extractSegmentFacts(spec, segs), spec);
    const sug = composeSuggestions(sents);
    expect(sug).toHaveLength(segs.length);
    expect(sug[0].range.x1).toBeGreaterThanOrEqual(sug[0].range.x0);
  });
});
