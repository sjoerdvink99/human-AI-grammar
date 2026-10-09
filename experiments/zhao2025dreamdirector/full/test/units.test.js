import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sanitizeSvg, selection, text } from '../server/validate.js';
import { validateEmotions } from '../server/emotions.js';
import { parseCliOutput } from '../server/provider.js';
import { composePictureBook } from '../server/compose.js';

test('sanitizeSvg strips scripts, handlers and external refs', () => {
  const out = sanitizeSvg('```svg\n<svg viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" /><use href="http://e.com/a"/></svg>\n```');
  assert.ok(out.startsWith('<svg xmlns='));
  assert.ok(!/script|onclick|e\.com/.test(out));
  assert.throws(() => sanitizeSvg('no svg here'));
});

test('selection must refer into its collection', () => {
  assert.deepEqual(selection(['a', 'a'], [{ id: 'a' }], 'x'), ['a']);
  assert.throws(() => selection(['z'], [{ id: 'a' }], 'x'), /unknown/);
});

test('emotions come from the fixed set', () => {
  assert.deepEqual(validateEmotions(['afraid', 'calm']), ['afraid', 'calm']);
  assert.throws(() => validateEmotions(['furious-ish']));
});

test('text bounds', () => { assert.throws(() => text('  ', 'x')); assert.equal(text(' a ', 'x'), 'a'); });

test('parseCliOutput prefers structured_output, falls back to result JSON', () => {
  assert.deepEqual(parseCliOutput(JSON.stringify({ structured_output: { a: 1 }, result: '' })), { a: 1 });
  assert.deepEqual(parseCliOutput(JSON.stringify({ result: 'Here: {"b":2}' })), { b: 2 });
  assert.throws(() => parseCliOutput(JSON.stringify({ is_error: true, result: 'nope' })));
});

test('composePictureBook embeds one illustration per scene', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'book-'));
  fs.writeFileSync(path.join(dir, 'a.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const html = composePictureBook([{ title: 'One <b>', text: 'Hi' }, { title: 'Two', text: 'Bye' }],
    [{ status: 'done', file: 'a.svg' }, { status: 'error' }], { clientName: 'Sam', imagesDir: dir });
  assert.match(html, /data:image\/svg\+xml;base64/);
  assert.match(html, /One &lt;b&gt;/);
  assert.match(html, /Illustration unavailable/);
  assert.throws(() => composePictureBook([{ title: 'a', text: 'b' }], [], { imagesDir: dir }));
});
