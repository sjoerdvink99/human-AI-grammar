import { describe, expect, it } from 'vitest';
import {
  accepts, allowsPrefix, emptyGraph, encodeStates, enumeratePaths, graphToRegex, mergeSequence,
  regexToGraph, toCharRegex, toggleEdge, addNode, START, END,
} from '../shared/constraints.ts';
import { buildRangeInputs, exportCode, extractBeamTree, sampleRows } from '../shared/tools.ts';
import { DATASET } from '../shared/dataset.ts';

describe('regex <-> graph', () => {
  const cases: [string, number[][], number[][]][] = [
    ['0 8 1 11', [[0, 8, 1, 11]], [[0, 8, 11], [0, 1, 11]]],
    ['0 (8 | 9) 2', [[0, 8, 2], [0, 9, 2]], [[0, 2], [0, 8, 9, 2]]],
    ['0 5? 11', [[0, 11], [0, 5, 11]], [[5, 11]]],
    ['0 (9 2)* 11', [[0, 11], [0, 9, 2, 11], [0, 9, 2, 9, 2, 11]], [[0, 9, 11]]],
    ['0 2+ 11', [[0, 2, 11], [0, 2, 9, 2, 11].filter((x) => x !== 9)], [[0, 11]]],
  ];
  for (const [re, yes, no] of cases) {
    it(re, () => {
      const g = regexToGraph(re);
      for (const s of yes) expect(accepts(g, s)).toBe(true);
      for (const s of no) expect(accepts(g, s)).toBe(false);
      // round trip keeps the language on the sample sequences
      const g2 = regexToGraph(graphToRegex(g)!);
      for (const s of yes) expect(accepts(g2, s)).toBe(true);
      for (const s of no) expect(accepts(g2, s)).toBe(false);
      // char regex used by exported code agrees
      const rx = new RegExp(`^(?:${toCharRegex(graphToRegex(g)!)})$`);
      for (const s of yes) expect(rx.test(encodeStates(s))).toBe(true);
      for (const s of no) expect(rx.test(encodeStates(s))).toBe(false);
    });
  }
  it('empty regex is unconstrained', () => {
    expect(accepts(regexToGraph(''), [3, 4, 5])).toBe(true);
    expect(graphToRegex(emptyGraph())).toBe('');
  });
  it('rejects unknown states and bad syntax', () => {
    expect(() => regexToGraph('0 99')).toThrow();
    expect(() => regexToGraph('(0 1')).toThrow();
  });
});

describe('tool compose (mergeSequence)', () => {
  it('builds a path and unions exactly', () => {
    let g = mergeSequence(emptyGraph(), [0, 0, 8, 1, 11]);
    expect(accepts(g, [0, 8, 1, 11])).toBe(true);
    g = mergeSequence(g, [0, 8, 2, 11]);
    expect(accepts(g, [0, 8, 1, 11])).toBe(true);
    expect(accepts(g, [0, 8, 2, 11])).toBe(true);
    expect(enumeratePaths(g)).toHaveLength(2);
    expect(accepts(g, [0, 8, 11])).toBe(false);
  });
  it('editing an edge changes the language', () => {
    let g = regexToGraph('0 8 1 11');
    const n1 = g.nodes.find((n) => n.state === 1)!.id;
    const n8 = g.nodes.find((n) => n.state === 8)!.id;
    const n11 = g.nodes.find((n) => n.state === 11)!.id;
    g = toggleEdge(g, n8, n11);
    expect(accepts(g, [0, 8, 11])).toBe(true);
    const [g2, id] = addNode(g, 5);
    const g3 = toggleEdge(toggleEdge(g2, n1, id), id, END);
    expect(accepts(g3, [0, 8, 1, 5])).toBe(true);
    expect(graphToRegex(toggleEdge(g3, START, n8))).toBeTruthy();
    expect(allowsPrefix(g3, [0, 8])).toBe(true);
  });
});

describe('tools', () => {
  it('beam tree has trunk and alternatives', () => {
    const input = DATASET[0];
    const t = extractBeamTree(input, [{ text: input.name, state: 0 }, { text: 'is a', state: 8 }, { text: input.eatType, state: 1 }], emptyGraph());
    expect(t.children.filter((c) => c.chosen)).toHaveLength(1);
    expect(t.children.length).toBeGreaterThan(1);
  });
  it('range inputs are a capped cartesian product', () => {
    const r = buildRangeInputs(DATASET[0], { food: ['Italian', 'French'], area: ['riverside', 'city centre'] });
    expect(r.total).toBe(4);
    expect(new Set(r.rows.map((x) => x.food + x.area)).size).toBe(4);
    expect(buildRangeInputs(DATASET[0], { food: ['a', 'b', 'c', 'd', 'e'], area: ['x', 'y', 'z'] }, 6).rows).toHaveLength(6);
  });
  it('sampling has no duplicates', () => {
    const s = sampleRows(DATASET, 6, 42);
    expect(new Set(s.map((r) => r.id)).size).toBe(6);
  });
  it('export contains the regex', () => {
    expect(exportCode(regexToGraph('0 8 (1 | 2) 11'))).toContain('0 8 (1 | 2) 11');
  });
});
