import test from 'node:test';
import assert from 'node:assert/strict';
import { findViolations, stripViolations, sanitizeSvgFragment, validateSceneSettings, validMatchIds, ValidationError } from '../server/validate.js';
import { rulesForTheme } from '../server/content.js';
import { selectSection, composeSynthesisWorkflow } from '../server/pipeline.js';
import { composeImage, loadBaseRendering } from '../server/imageModel.js';

const settings = { theme: 'reconstruction', style: 'watercolour', timeOfDay: 'dawn', weather: 'clear' };

test('forbidden terms are detected per theme with word boundaries', () => {
  const rules = rulesForTheme('reconstruction');
  assert.deepEqual(findViolations('A tower with cars parked', rules).map(v => v.term), ['cars']);
  assert.equal(findViolations('a scarf and a carved door', rules).length, 0);
  assert.equal(findViolations('cars on asphalt', rulesForTheme('future')).length, 0); // R2 only for reconstruction
});

test('stripViolations removes offending clauses', () => {
  const rules = rulesForTheme('reconstruction');
  const out = stripViolations('A tower at dawn, two cars nearby, rice paddies glowing.', rules);
  assert.ok(!/cars/.test(out) && /rice paddies/.test(out));
});

test('scene settings validated against fixed sets', () => {
  assert.deepEqual(validateSceneSettings(settings), settings);
  assert.throws(() => validateSceneSettings({ ...settings, theme: 'cyberpunk' }), ValidationError);
});

test('match ids restricted to heritage knowledge', () => {
  assert.deepEqual(validMatchIds(['k-crowns', 'nope', 'k-crowns']), ['k-crowns']);
});

test('SVG sanitizer drops scripts, handlers, external refs and text', () => {
  const out = sanitizeSvgFragment('<g onclick="x()"><script>alert(1)</script><rect x="1" fill="url(http://e.vil)"/><circle r="2" fill="url(#vg)"/><text>hi</text><image href="http://x"/></g>');
  assert.equal(out, '<g><rect x="1"/><circle r="2" fill="url(#vg)"/></g>');
});

test('tool_1 select returns section content and scene', () => {
  const { sectionContent, historicalScene } = selectSection('futures');
  assert.ok(sectionContent.entries.every(e => e.sections.includes('futures')));
  assert.match(historicalScene, /scene-futures/);
  assert.throws(() => selectSection('other'), ValidationError);
});

test('tool_2 compose requires confirmation and builds a 4-image workflow', () => {
  assert.throws(() => composeSynthesisWorkflow('p', settings, undefined), ValidationError);
  const r = composeSynthesisWorkflow('A tower', settings, 'accepted', 100);
  assert.equal(r.seeds.length, 4);
  assert.equal(r.nodes.find(n => n.type === 'Img2ImgSampler').inputs.batchSize, 4);
  assert.match(r.negativePrompt, /smartphone/);
});

test('image compositing keeps the base tower and recolours it', () => {
  const base = loadBaseRendering();
  const svg = composeImage(base, { background: '<rect width="800" height="600" fill="#123456"/>', foreground: '', palette: { wall: '#aa0000', shade: 'bad', crown: '#00aa00' } }, 'ink wash', 5);
  assert.match(svg, /^<svg/);
  assert.match(svg, /#aa0000/);
  assert.match(svg, /#b5a993/); // invalid colour falls back
  assert.match(svg, /#123456/);
});
