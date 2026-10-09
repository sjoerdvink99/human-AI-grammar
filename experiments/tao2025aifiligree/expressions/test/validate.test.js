import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateGenerationSettings,
  validateImageWeight,
  validateRegion,
  parseImageDataUrl,
  sanitizeSvg,
  getViewBox,
  ValidationError,
} from '../server/validate.js';

test('generation_settings defaults and bounds', () => {
  assert.deepEqual(validateGenerationSettings({}), { count: 4, style: 'flat illustration', aspectRatio: '1:1', detail: 'medium', palette: '' });
  assert.throws(() => validateGenerationSettings({ count: 9 }), ValidationError);
  assert.throws(() => validateGenerationSettings({ style: 'oil' }), ValidationError);
  assert.throws(() => validateGenerationSettings({ aspectRatio: '2:1' }), ValidationError);
});

test('image_weight in [0,1]', () => {
  assert.equal(validateImageWeight('0.5'), 0.5);
  assert.throws(() => validateImageWeight(1.5), ValidationError);
  assert.throws(() => validateImageWeight('x'), ValidationError);
});

test('region is clamped to the viewBox', () => {
  assert.deepEqual(validateRegion({ x: -10, y: 10, width: 100, height: 1000 }, [0, 0, 200, 200]), { x: 0, y: 10, width: 100, height: 190 });
  assert.throws(() => validateRegion({ x: 300, y: 0, width: 10, height: 10 }, [0, 0, 200, 200]), ValidationError);
  assert.throws(() => validateRegion({ x: 0, y: 0, width: 0, height: 10 }), ValidationError);
});

test('reference image data URL', () => {
  const r = parseImageDataUrl('data:image/png;base64,iVBORw0KGgo=');
  assert.equal(r.ext, 'png');
  assert.throws(() => parseImageDataUrl('data:text/html;base64,AAAA'), ValidationError);
});

test('sanitizeSvg strips scripts and handlers and keeps viewBox', () => {
  const raw = `CAPTION: a circle\n<svg viewBox="0 0 100 100" onload="alert(1)"><script>alert(1)</script><circle cx="50" cy="50" r="40" fill="url(http://evil/x)" onclick="x()"/><image href="http://evil/a.png"/></svg> trailing`;
  const s = sanitizeSvg(raw);
  assert.ok(s.startsWith('<svg'));
  assert.ok(s.endsWith('</svg>'));
  assert.ok(!/script|onload|onclick|evil/.test(s));
  assert.deepEqual(getViewBox(s), [0, 0, 100, 100]);
  assert.match(s, /xmlns=/);
});

test('sanitizeSvg adds fallback viewBox and rejects non-SVG', () => {
  const s = sanitizeSvg('<svg><rect width="10" height="10" fill="red"/><rect x="20" width="10" height="10"/></svg>', [0, 0, 800, 600]);
  assert.deepEqual(getViewBox(s), [0, 0, 800, 600]);
  assert.throws(() => sanitizeSvg('no svg here'), ValidationError);
});
