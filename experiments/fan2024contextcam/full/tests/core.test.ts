import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractJson } from '../server/llm.ts';
import { sanitizeSvg, extractSvg } from '../server/imageModels.ts';
import { extractContext } from '../server/contextTool.ts';

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"themes":["a","b","c"]}\n```'), { themes: ['a', 'b', 'c'] });
  assert.deepEqual(extractJson('{"a":1} trailing'), { a: 1 });
});

test('sanitizeSvg strips active content and external refs', () => {
  const dirty = '<svg><script>alert(1)</script><rect onclick="x()" width="1"/><image href="https://evil/x.png"/><use href="#a"/><rect fill="url(https://x)"/><foreignObject><div/></foreignObject></svg>';
  const s = sanitizeSvg(extractSvg('here: ' + dirty + ' done'));
  assert.ok(!/script|onclick|evil|foreignObject|https/.test(s), s);
  assert.ok(s.includes('href="#a"'));
  assert.ok(s.includes('xmlns='));
});

test('tool_1 extract builds a context record from readings', async () => {
  const ctx = await extractContext({ local_time: 'Monday, 9:00', location_label: 'park', facial_expression: 'happy', music: '', screen_content: '  news ' });
  assert.deepEqual(ctx, { time: 'Monday, 9:00', location: 'park', facial_expression: 'happy', screen_content: 'news' });
});
