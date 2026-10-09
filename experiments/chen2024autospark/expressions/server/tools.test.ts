import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AXES } from './axes.ts';
import { sanitizeSvg } from './models.ts';
import * as T from './tools.ts';

const fb = [
  { id: 'a', carId: 'c1', text: 'sporty and sleek', rating: 5 },
  { id: 'b', carId: 'c2', text: 'cute and friendly', rating: 4 },
  { id: 'c', carId: 'c1', text: 'sporty, aggressive', rating: 4 },
];

test('tool_1 aggregate, select and compose network', () => {
  const words = T.tool1Aggregate({ a: ['sporty', 'sleek'], b: ['cute', 'friendly'], c: ['sporty', 'aggressive'] });
  assert.equal(words[0].word, 'sporty');
  assert.equal(words[0].count, 2);
  assert.deepEqual(T.tool1SelectFrequent(words, 2).map((w) => w.word), ['sporty']);
  const net = T.tool1ComposeNetwork(words, fb, ['c1', 'c2']);
  assert.ok(net.wordEdges.some((e) => e.a === 'sleek' && e.b === 'sporty'));
  assert.equal(net.carEdges.find((e) => e.word === 'sporty')!.weight, 2);
});

test('tool_1 match images prefers cars linked to path words', () => {
  const words = T.tool1Aggregate({ a: ['sporty'], b: ['cute'] });
  const net = T.tool1ComposeNetwork(words, fb, ['c1', 'c2']);
  const res = T.tool1MatchImages(['sporty'], net, {});
  assert.equal(res[0].imageId, 'c1');
});

test('tool_2 thinking map grows and paths resolve', () => {
  let m = T.tool2InitMap('Sporty');
  m = T.tool2AddWords(m, 'root', ['dynamic', 'agile'], 1);
  const child = m.nodes[1].id;
  m = T.tool2AddWords(m, child, ['fluid'], 2);
  const leaf = m.nodes[3].id;
  assert.deepEqual(T.pathTo(m, leaf).map((n) => n.label), ['sporty', 'dynamic', 'fluid']);
  assert.equal(m.version, 3);
});

test('tool_3 layout normalises to unit square', () => {
  const v = (k: number) => AXES.map((_, i) => Math.sin(i * k));
  const out = T.tool3Layout('similarity', [1, 2, 3, 4].map((k) => ({ id: String(k), group: 'generated' as const, vec: v(k) })));
  for (const p of out.points) { assert.ok(p.x >= 0 && p.x <= 1); assert.ok(p.y >= 0 && p.y <= 1); }
});

test('tool_4 decompose, evaluate, heatmap', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300"/></svg>';
  const masked = T.tool4Decompose(svg);
  assert.equal(masked.length, T.GRID * T.GRID);
  assert.match(masked[0].svg, /<rect x="0" y="0" width="100" height="100" fill="#808080"\/><\/svg>$/);
  const kw = [1, 0], full = [1, 0];
  const rel = T.tool4Evaluate(full, [[0, 1], [1, 0], [0.7, 0.7]], kw);
  assert.equal(rel[0], 1);
  assert.equal(rel[1], 0);
  assert.match(T.tool4Heatmap(svg, Array(9).fill(0.5)), /hsl\(120/);
});

test('sanitizeSvg strips scripts and handlers', () => {
  const out = sanitizeSvg('here: <svg><script>alert(1)</script><rect onclick="x()" /><image href="http://evil/x.png"/></svg> done');
  assert.doesNotMatch(out, /script|onclick|evil/);
  assert.match(out, /viewBox/);
});
