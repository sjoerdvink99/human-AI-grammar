import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractSvg, sanitizeSvg, normalizeSvg, prefixIds, compositeRegion, regionBBox } from '../server/svg.js';
import {
  validateGenerationSettings,
  validateImageWeight,
  validateRegion,
  validateReferenceImage,
  ValidationError,
} from '../server/validate.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="g"/></defs><circle cx="10" cy="10" r="5" fill="url(#g)"/></svg>';

test('extractSvg pulls the svg out of surrounding prose', () => {
  assert.equal(extractSvg('Here you go:\n```svg\n' + SVG + '\n```'), SVG);
  assert.throws(() => extractSvg('no image'));
});

test('sanitizeSvg strips scripts, handlers and external refs', () => {
  const dirty = '<svg><script>alert(1)</script><rect onclick="x()" width="1"/><image href="http://evil/x.png"/><use href="#a"/><rect fill="url(http://x)"/></svg>';
  const s = sanitizeSvg(dirty);
  assert.ok(!/script|onclick|evil|http/.test(s));
  assert.ok(s.includes('href="#a"'));
});

test('normalizeSvg sets size and rejects empty output', () => {
  const n = normalizeSvg('text ' + SVG, 768, 512);
  assert.match(n, /width="768" height="512" viewBox="0 0 512 512"/);
  assert.throws(() => normalizeSvg('<svg viewBox="0 0 10 10"></svg>', 10, 10));
});

test('prefixIds renames ids and references', () => {
  const p = prefixIds(SVG, 'r2-');
  assert.ok(p.includes('id="r2-g"') && p.includes('url(#r2-g)'));
});

test('compositeRegion keeps the base and masks the patch to the region', () => {
  const region = { strokes: [{ radius: 10, points: [[100, 100], [150, 120]] }] };
  const out = compositeRegion(normalizeSvg(SVG, 512, 512), normalizeSvg(SVG, 512, 512), region, 512, 512, 2);
  assert.match(out, /<mask id="redraw-mask-2"/);
  assert.match(out, /data-layer="base"/);
  // feather filter must not use bbox units: a straight stroke has a zero-width bbox
  assert.match(out, /<filter id="redraw-feather-2" filterUnits="userSpaceOnUse"/);
  assert.match(out, /mask="url\(#redraw-mask-2\)"/);
  assert.ok(out.includes('id="r2-g"') && out.includes('id="g"'));
  assert.deepEqual(regionBBox(region, 512, 512), { x: 90, y: 90, width: 70, height: 40 });
});

test('generation_settings validation', () => {
  assert.deepEqual(validateGenerationSettings({ width: 512, height: 512, count: 3 }), { width: 512, height: 512, count: 3 });
  assert.throws(() => validateGenerationSettings({ width: 100, height: 512, count: 1 }), ValidationError);
  assert.throws(() => validateGenerationSettings({ width: 512, height: 512, count: 9 }), ValidationError);
});

test('image_weight, region and reference validation', () => {
  assert.equal(validateImageWeight('0.555'), 0.56);
  assert.throws(() => validateImageWeight(2), ValidationError);
  assert.throws(() => validateRegion({ strokes: [] }, 512, 512), ValidationError);
  assert.deepEqual(validateRegion({ strokes: [{ radius: 5, points: [[-4, 600]] }] }, 512, 512).strokes[0].points, [[0, 512]]);
  assert.throws(() => validateReferenceImage('data:text/plain;base64,aGk='), ValidationError);
  assert.equal(validateReferenceImage('data:image/png;base64,aGk=').mime, 'image/png');
});
