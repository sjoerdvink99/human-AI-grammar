import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { matchPatterns } from '../lib/match.js';
import { composeRecord } from '../lib/compose.js';
import { validateHtml } from '../lib/steps.js';
import { extractJson, DATA_DIR } from '../lib/model.js';
import { renderHtml, closeBrowser } from '../lib/render.js';

fs.mkdirSync(DATA_DIR, { recursive: true });

test('tool_1 match returns relevant patterns', () => {
  const out = matchPatterns(['pricing plans with a recommended tier', 'dark color scheme with neon accent']);
  const names = out.map((p) => p.name);
  assert.ok(names.includes('Pricing table'));
  assert.ok(names.includes('Dark theme'));
});

test('tool_3 compose builds record and accumulates revisions', () => {
  const r1 = composeRecord({ brief: 'b', baseCode: '<html></html>', revision: 'first', regions: [{ x: 1.4, y: 2, w: 3, h: 4 }], round: 1 });
  assert.equal(r1.round, 2);
  assert.deepEqual(r1.regions[0], { x: 1, y: 2, w: 3, h: 4 });
  const r2 = composeRecord({ brief: 'b', baseCode: '<html></html>', revision: 'second', round: 2, previous: r1 });
  assert.deepEqual(r2.revisionHistory, ['first', 'second']);
  assert.throws(() => composeRecord({ brief: 'b', baseCode: 'x', revision: '' }));
});

test('generated code validation', () => {
  assert.match(validateHtml('```html\n<html><body>x</body></html>\n```'), /^<html>/);
  assert.throws(() => validateHtml('just text'));
});

test('extractJson tolerates fences', () => {
  assert.deepEqual(extractJson('here:\n```json\n{"a":1}\n```'), { a: 1 });
});

test('tool_2 execute renders and reports', async () => {
  const out = await renderHtml('<html><head><title>T</title></head><body><h1>Hi</h1><script>nope()</script><img src="https://x.invalid/a.png"></body></html>');
  assert.equal(out.report.title, 'T');
  assert.equal(out.report.ok, false);
  assert.equal(out.report.imagesMissingAlt, 1);
  assert.ok(out.report.blockedRequests.length >= 1);
  assert.ok(fs.existsSync(DATA_DIR + '/' + out.image.split('/').pop()));
  await closeBrowser();
});
