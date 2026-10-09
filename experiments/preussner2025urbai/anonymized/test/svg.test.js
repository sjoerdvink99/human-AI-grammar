import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvg, normalizeSvg, validateSvg, extractRasters, restoreRasters, wrapRaster, viewBoxOf } from '../server/svg.js';

test('sanitizeSvg removes scripts, handlers and external hrefs', () => {
  const s = sanitizeSvg('<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="1" height="1"/><image href="http://evil/x.png"/></svg>');
  assert.ok(!/script|onclick|evil/.test(s));
});

test('normalizeSvg extracts from code fences and adds xmlns', () => {
  const s = normalizeSvg('Here:\n```svg\n<svg viewBox="0 0 10 10"><rect width="1" height="1"/></svg>\n```');
  assert.match(s, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
});

test('normalizeSvg adds viewBox from width/height', () => {
  assert.match(normalizeSvg('<svg width="20" height="30"><g></g></svg>'), /viewBox="0 0 20 30"/);
});

test('validateSvg rejects truncated output', () => {
  assert.throws(() => validateSvg('<svg viewBox="0 0 1 1"><g><rect/></svg>'), /Unbalanced|Unclosed/);
  assert.throws(() => validateSvg('<svg viewBox="0 0 1 1"><g>'), /end with/);
});

test('rasters round-trip through placeholders', () => {
  const svg = wrapRaster('image/png', 'QUJD', 100, 50);
  const { svg: stripped, images } = extractRasters(svg, 'X');
  assert.ok(stripped.includes('raster:X1'));
  assert.equal(images[0].base64, 'QUJD');
  assert.equal(restoreRasters(stripped, images), svg);
  assert.deepEqual(viewBoxOf(svg), { x: 0, y: 0, width: 100, height: 50 });
});

test('invented raster placeholders are dropped', () => {
  assert.ok(!restoreRasters('<svg viewBox="0 0 1 1"><image href="raster:NOPE"/></svg>', []).includes('raster:'));
});

test('truncated SVG is repaired by closing open tags', () => {
  const s = normalizeSvg('<svg viewBox="0 0 10 10"><g id="a"><rect width="1" height="1"/><path d="M0 0 L');
  assert.match(s, /<\/g><\/svg>$/);
});
