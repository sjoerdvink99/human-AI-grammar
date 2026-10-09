import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSvg } from '../server/generate.js';
import { parseOpenverse, proxyImage } from '../server/search.js';

test('validateSvg extracts, sanitises and sizes the SVG', () => {
  const out = validateSvg('Here you go:\n```svg\n<svg viewBox="0 0 100 100" width="100"><script>alert(1)</script><rect onclick="x()" width="100" height="100"/><circle r="4" href="http://evil"/><image href="http://x/y.png"/></svg>\n```');
  assert.match(out, /^<svg/);
  assert.match(out, /width="512" height="512"/);
  assert.match(out, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.doesNotMatch(out, /script|onclick|evil|<image/);
});

test('validateSvg rejects non-SVG and empty SVG output', () => {
  assert.throws(() => validateSvg('I cannot draw that.'), /did not return an SVG/);
  assert.throws(() => validateSvg('<svg></svg>'), /almost no content/);
});

test('parseOpenverse maps results', () => {
  const r = parseOpenverse({ results: [{ id: 'a', title: 'Chair', url: 'https://x/a.jpg', thumbnail: 'https://x/t.jpg', creator: 'Ann', license: 'by', provider: 'flickr' }, { id: 'b', url: 'ftp://nope' }] });
  assert.equal(r.length, 1);
  assert.equal(r[0].credit, 'Ann · CC BY · flickr');
});

test('proxyImage blocks local hosts and bad protocols', async () => {
  await assert.rejects(proxyImage('file:///etc/passwd'), /bad protocol/);
  await assert.rejects(proxyImage('http://127.0.0.1/x.png'), /blocked/);
});
