import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseCsv, tool1Select, tool2Extract, tool3Modify, pca2 } from '../server/pipeline.js';
import { tool6MatchNeighbours, tool6MatchQuery, cosine } from '../server/match.js';
import { validateVectors } from '../server/embed.js';
import { parseJsonReply } from '../server/llm.js';

test('process 1 tool steps on sample', () => {
  const r1 = parseCsv(fs.readFileSync('data/sample.csv', 'utf8'));
  const r2 = tool1Select(r1, 30);
  assert.equal(r2.rows.length, 30);
  const r3 = tool2Extract(r2);
  assert.equal(r3.textColumn, 'text');
  assert.equal(r3.groupColumn, 'category');
  const r4 = tool3Modify({ ...r3, rows: [...r3.rows, { ...r3.rows[0], id: 'dup', text: '  ' + r3.rows[0].text.toUpperCase() }] });
  assert.equal(r4.rows.length, 30);
});

test('pca2 returns bounded 2-D points', () => {
  const pts = pca2([[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0]]);
  assert.equal(pts.length, 4);
  for (const p of pts) assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1);
});

test('tool_6 match', () => {
  const ids = ['a', 'b', 'c'];
  const r5 = [[1, 0], [0.9, 0.1], [0, 1]], r6 = [[0, 1], [1, 0], [0.1, 0.9]];
  const n = tool6MatchNeighbours({ ids, r5, r6, seedIds: ['a'], k: 1 });
  assert.deepEqual(n.map(r => r.neighbor).sort(), ['b', 'c']);
  assert.ok(n.find(r => r.neighbor === 'b').inA);
  assert.equal(tool6MatchQuery({ ids, r5, r24: [0, 1], k: 1 })[0].id, 'c');
  assert.equal(cosine([1, 0], [1, 0]), 1);
});

test('model output validation', () => {
  assert.deepEqual(validateVectors(parseJsonReply('```json\n{"vectors":[[2,-1]]}\n```'), 1, 2), [[1, 0]]);
  assert.throws(() => validateVectors({ vectors: [[1]] }, 1, 2));
  assert.throws(() => validateVectors({ vectors: [] }, 1, 2));
});
