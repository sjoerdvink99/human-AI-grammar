import { describe, expect, it } from 'vitest';
import type { Code, PromptTree } from '../src/types.ts';
import * as T from '../src/tool1/tree.ts';
import { serializeTree } from '../src/tool1/serialize.ts';
import { applySegments, programText, syncFromProgram } from '../src/tool1/program.ts';
import { composeSteps } from '../src/tool1/compose.ts';
import { buildHighlightView } from '../src/tool1/highlight.ts';
import { extractBlockChanges } from '../src/tool1/history.ts';

function sample(): { tree: PromptTree; code: Code; ids: string[] } {
  const tree: PromptTree = {
    rootIds: ['a', 'c'],
    blocks: {
      a: { id: 'a', text: 'Load the iris data', children: ['b'] },
      b: { id: 'b', text: 'use sklearn', children: [] },
      c: { id: 'c', text: 'Plot petal length', children: [] },
    },
  };
  const code = { segments: { a: 'import numpy as np', b: 'from sklearn.datasets import load_iris\nX = load_iris().data', c: 'import matplotlib.pyplot as plt\nplt.hist(X[:, 2])' } };
  return { tree, code, ids: ['a', 'b', 'c'] };
}

describe('tool_1 translate: serializeTree', () => {
  it('serializes indices and depths in pre-order', () => {
    const { tree } = sample();
    const s = serializeTree(tree);
    expect(s.text).toBe('[1] (depth 0) Load the iris data\n[2] (depth 1) use sklearn\n[3] (depth 0) Plot petal length');
    expect(s.indexToId).toEqual({ 1: 'a', 2: 'b', 3: 'c' });
  });
  it('adds change flags for modify', () => {
    const { tree } = sample();
    const t = T.setText(tree, 'b', 'use sklearn datasets');
    expect(serializeTree(t, true).text).toContain('[2] (depth 1) {edited} use sklearn datasets');
  });
});

describe('tree operations', () => {
  it('indents, outdents and moves', () => {
    const { tree } = sample();
    let t = T.indentBlock(tree, 'c');
    expect(t.blocks.a.children).toEqual(['b', 'c']);
    t = T.outdentBlock(t, 'c');
    expect(t.rootIds).toEqual(['a', 'c']);
    t = T.moveBlock(t, 'c', -1);
    expect(t.rootIds).toEqual(['c', 'a']);
    expect(t.blocks.c.flag).toBe('moved');
  });
  it('removes a block with descendants', () => {
    const { tree } = sample();
    const t = T.removeBlock(tree, 'a');
    expect(Object.keys(t.blocks)).toEqual(['c']);
  });
});

describe('program text and direct edits (tool_1 modify)', () => {
  it('round-trips program text', () => {
    const { tree, code } = sample();
    const p = programText(tree, code);
    const r = syncFromProgram(p.text, tree, code);
    expect(r.changed).toEqual([]);
    expect(r.code.segments).toEqual(code.segments);
  });
  it('propagates an edited segment to its block', () => {
    const { tree, code } = sample();
    const text = programText(tree, code).text.replace('plt.hist(X[:, 2])', 'plt.hist(X[:, 2], bins=20)');
    const r = syncFromProgram(text, tree, code);
    expect(r.changed).toEqual(['c']);
    expect(r.tree.blocks.c.codeEdited).toBe(true);
    expect(r.code.segments.c).toContain('bins=20');
  });
  it('creates a prompt block from a "# @block new:" marker', () => {
    const { tree, code } = sample();
    const text = programText(tree, code).text + '\n# @block new: Print the mean\nprint(X.mean())';
    const r = syncFromProgram(text, tree, code);
    expect(r.created).toHaveLength(1);
    const nid = r.created[0];
    expect(r.tree.blocks[nid].text).toBe('Print the mean');
    expect(r.tree.rootIds).toEqual(['a', 'c', nid]);
    expect(r.code.segments[nid]).toBe('print(X.mean())');
  });
  it('applies model segments by index', () => {
    const { code } = sample();
    const out = applySegments(code, [{ block: 3, code: 'print(1)\n' }], { 1: 'a', 2: 'b', 3: 'c' });
    expect(out.segments.c).toBe('print(1)');
    expect(out.segments.a).toBe(code.segments.a);
  });
});

describe('tool_1 compose (List Steps)', () => {
  it('splits a segment into child blocks without changing the code', () => {
    const { tree, code } = sample();
    const before = Object.values(code.segments).join('\n');
    const r = composeSteps(tree, code, 'c', [
      { startLine: 1, endLine: 1, summary: 'Import matplotlib' },
      { startLine: 2, endLine: 2, summary: 'Draw a histogram of petal length' },
    ]);
    expect(r.tree.blocks.c.children).toEqual(r.childIds);
    expect(r.code.segments.c).toBe('');
    expect(r.childIds.map((id) => r.code.segments[id])).toEqual(['import matplotlib.pyplot as plt', 'plt.hist(X[:, 2])']);
    const after = programText(r.tree, r.code).text.split('\n').filter((l) => l.trim() && !l.startsWith('# @block')).join('\n');
    expect(after).toBe(before);
  });
});

describe('tool_1 translate (highlight view)', () => {
  it('maps correspondences to block marks and code lines, dropping invalid ones', () => {
    const { tree, code } = sample();
    const program = programText(tree, code).text;
    const view = buildHighlightView(
      [
        { block: 1, phrase: 'iris data', code: 'X = load_iris().data', score: 0.9 },
        { block: 3, phrase: 'petal length', code: '  plt.hist(X[:, 2])', score: 0.7 },
        { block: 2, phrase: 'not in text', code: 'nope()', score: 0.5 },
      ],
      tree, { 1: 'a', 2: 'b', 3: 'c' }, program, { blockId: 'a', text: 'iris', start: 9 },
    );
    expect(view.blockMarks.c).toEqual([{ start: 5, end: 17, score: 0.7 }]);
    expect(view.codeLines.length).toBe(2);
    expect(view.dropped).toBe(1);
  });
});

describe('tool_1 extract (revision changes)', () => {
  it('lists changes of one block across snapshots', () => {
    const { tree, code } = sample();
    const t2 = T.setText(tree, 'c', 'Plot petal width');
    const snaps = [
      { version: 1, label: 'Generated code', time: 1, tree, code },
      { version: 2, label: 'Direct code edit', time: 2, tree, code: { segments: { ...code.segments, a: 'import numpy' } } },
      { version: 3, label: 'Updated', time: 3, tree: t2, code: { segments: { ...code.segments, c: 'plt.hist(X[:, 3])' } } },
    ];
    const ch = extractBlockChanges(snaps, 'c');
    expect(ch).toHaveLength(1);
    expect(ch[0]).toMatchObject({ promptChanged: true, codeChanged: true });
  });
});
