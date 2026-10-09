import { describe, expect, it } from 'vitest';
import { composeDetailPrompts, composeExpandPrompt, composeIdeaPrompts } from '../shared/compose.ts';
import {
  attachChildren,
  attachUserIdea,
  composeTrees,
  composeVariantTrees,
  countNodes,
  layoutMap,
  selectBranchesForAlternatives,
  selectNode,
  wrap,
} from '../shared/graph.ts';
import { extractJson } from '../server/model.ts';
import { BriefSchema, StringListSchema, type Brief } from '../shared/types.ts';

const brief: Brief = { topic: 'Walkable towns', context: 'small budget', branches: 3, ideasPerBranch: 2, detailsPerIdea: 1 };
const branches = ['Streets', 'Shops', 'Parks'];
const ideas = [['Wider sidewalks', 'Slow traffic'], ['Corner stores'], []];
const details = [[{ idea: 'slow traffic', items: ['Speed bumps'] }, { idea: 'wider sidewalks', items: ['Reclaim parking'] }], [], []];

describe('compose (tool)', () => {
  it('builds one idea prompt per branch from r1 + r2', () => {
    const p = composeIdeaPrompts(brief, branches);
    expect(p).toHaveLength(3);
    expect(p[1]).toContain('"Shops"');
    expect(p[1]).toContain('exactly 2');
    expect(p[0]).toContain('small budget');
  });
  it('detail prompts list the ideas of the branch', () => {
    const p = composeDetailPrompts(brief, branches, ideas);
    expect(p[0]).toContain('- Slow traffic');
  });
  it('composes trees matching details to ideas by text', () => {
    const trees = composeTrees(branches, ideas, details);
    expect(trees).toHaveLength(3);
    expect(trees[0].root.children[0].text).toBe('Wider sidewalks');
    expect(trees[0].root.children[0].children[0].text).toBe('Reclaim parking');
    expect(trees[0].root.children[1].children[0].text).toBe('Speed bumps');
    expect(trees[2].root.children).toHaveLength(0);
  });
  it('expand prompt contains the selection and the tree outline', () => {
    const trees = composeTrees(branches, ideas, details);
    const sel = selectNode(trees, 0, trees[0].root.children[1].id)!;
    expect(sel.path).toEqual(['Streets', 'Slow traffic']);
    const p = composeExpandPrompt(brief, trees[0].root, sel, { direction: 'risks', count: 2, guidance: '' });
    expect(p).toContain('Selected node: "Slow traffic"');
    expect(p).toContain('  - Slow traffic');
    expect(p).toContain('risks');
  });
});

describe('graph tools', () => {
  const trees = composeTrees(branches, ideas, details);
  it('attaches generated children as fresh nodes', () => {
    const id = trees[1].root.children[0].id;
    const t = attachChildren(trees[1].root, id, ['A', 'B']);
    expect(t.children[0].children.map((c) => c.text)).toEqual(['A', 'B']);
    expect(t.children[0].children.every((c) => c.fresh)).toBe(true);
    // earlier fresh marks are cleared on the next update
    const t2 = attachChildren(t, t.id, ['C']);
    expect(t2.children[0].children.some((c) => c.fresh)).toBe(false);
  });
  it('attaches a user idea with elaborations', () => {
    const t = attachUserIdea(trees[2].root, trees[2].root.id, ' My idea ', ['e1', 'e2']);
    expect(t.children[0]).toMatchObject({ text: 'My idea', kind: 'user' });
    expect(t.children[0].children).toHaveLength(2);
  });
  it('variant trees replace the node children', () => {
    const v = composeVariantTrees(trees[0].root, trees[0].root.id, [{ label: 'x', items: ['1', '2'] }, { label: 'y', items: ['3'] }]);
    expect(v).toHaveLength(2);
    expect(v[1].root.children.map((c) => c.text)).toEqual(['3']);
  });
  it('tool select picks the least developed branches in original order', () => {
    expect(countNodes(trees[0].root)).toBe(5);
    expect(selectBranchesForAlternatives(branches, trees, 2)).toEqual(['Shops', 'Parks']);
  });
  it('lays out the map with the topic at depth 0', () => {
    const l = layoutMap('Topic', trees);
    expect(l.nodes.find((n) => n.depth === 0)?.node.text).toBe('Topic');
    expect(l.links).toHaveLength(l.nodes.length - 1);
    expect(l.height).toBeGreaterThan(0);
  });
  it('wraps text', () => {
    expect(wrap('one two three four', 9)).toEqual(['one two', 'three', 'four']);
  });
});

describe('validation', () => {
  it('extracts JSON from fenced output', () => {
    expect(StringListSchema.parse(extractJson('Sure!\n```json\n{"items":["a"]}\n```'))).toEqual({ items: ['a'] });
  });
  it('rejects an empty topic', () => {
    expect(BriefSchema.safeParse({ ...brief, topic: '  ' }).success).toBe(false);
  });
});
