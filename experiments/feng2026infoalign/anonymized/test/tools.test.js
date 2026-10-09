import test from 'node:test';
import assert from 'node:assert/strict';
import { wrapText, evaluateContent, generateLayouts, composeCanvas, canvasToSvg, TEMPLATES } from '../public/tools.js';
import { sanitizeSvg, enforceKeyword, validateStyleSpec } from '../server/operations.js';

const sections = [
  { id: 's1', heading: 'Ridership tripled', text: 'Daily trips rose from 1,800 to 5,400 on the pilot corridors.' },
  { id: 's2', heading: 'Safer streets', text: 'Serious crashes fell by 61 percent after the lanes opened.' },
  { id: 's3', heading: 'Business grew', text: 'Retail sales grew 9 percent versus 4 percent citywide.' },
];
const outline = { nodes: [{ id: 'title', label: 'T' }, ...sections.map((s) => ({ id: s.id, label: s.heading }))],
  links: [{ source: 'title', target: 's1', type: 'elaboration' }, { source: 's1', target: 's2', type: 'sequence' }, { source: 's2', target: 's3', type: 'contrast' }] };
const facts = [
  { id: 'f1', sectionId: 's1', text: 'Daily bike trips tripled to 5,400' },
  { id: 'f2', sectionId: 's2', text: 'Serious injury crashes fell 61 percent' },
  { id: 'f3', sectionId: 's3', text: 'Retail sales rose 9 percent' },
];
const keywords = [{ factId: 'f1', keyword: 'bike trips' }, { factId: 'f2', keyword: 'crashes' }, { factId: 'f3', keyword: 'nonexistent' }];
const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>';
const icons = facts.map((f) => ({ factId: f.id, svg: icon }));
const illustrations = [{ id: 'il1', prompt: 'city', svg: '<svg viewBox="0 0 400 300"><rect width="400" height="300" fill="#eee"/></svg>' }];
const style_spec = validateStyleSpec({ title: 'Bike lanes work', subtitle: 'Two years of results', palette: { background: '#ffffff', primary: '#123456', secondary: 'bad', accent: '#FF8800', text: '#111111' }, font: 'serif', tone: 'formal', illustration_prompts: ['city'] });
const all = { sections, outline, facts, keywords, icons, illustrations, style_spec };

test('wrapText keeps character offsets', () => {
  const t = 'one two three four five six seven';
  const lines = wrapText(t, 60, 10);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.equal(t.slice(l.start, l.start + l.text.length), l.text);
});

test('validateStyleSpec fixes invalid colours', () => {
  assert.equal(style_spec.palette.secondary, '#4A90C2');
  assert.equal(style_spec.palette.primary, '#123456');
});

test('enforceKeyword returns a span of the fact', () => {
  assert.equal(enforceKeyword(facts[0], 'BIKE trips'), 'bike trips');
  const fb = enforceKeyword(facts[2], 'unicorn');
  assert.ok(facts[2].text.includes(fb));
});

test('sanitizeSvg strips scripts and handlers', () => {
  const s = sanitizeSvg('junk <svg onload="x()"><script>alert(1)</script><a href="http://x"><rect/></a></svg> tail');
  assert.ok(!/script|onload|http:\/\/x/.test(s));
  assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'));
  assert.equal(sanitizeSvg('no svg here'), null);
});

test('[tool_1 evaluate] produces metrics and warnings', () => {
  const m = evaluateContent(all);
  assert.equal(m.sectionCount, 3);
  assert.equal(m.factCount, 3);
  assert.equal(m.iconCoverage, 1);
  assert.ok(Math.abs(m.keywordCoverage - 2 / 3) < 1e-9);
  assert.ok(m.warnings.some((w) => w.includes('keyword')));
  assert.equal(m.linkTypes.sequence, 1);
});

test('[tool_2 generate] yields one candidate per template, sections inside canvas', () => {
  const m = evaluateContent(all);
  const layouts = generateLayouts({ ...all, content_metrics: m });
  assert.equal(layouts.length, TEMPLATES.length);
  for (const l of layouts) {
    const secs = l.regions.filter((r) => r.role === 'section');
    assert.equal(secs.length, 3);
    for (const r of l.regions) {
      assert.ok(r.x >= 0 && r.x + r.w <= l.width + 0.01, `${l.id} ${r.role} x`);
      assert.ok(r.y + r.h <= l.height, `${l.id} ${r.role} y`);
    }
    assert.ok(l.score >= 0 && l.score <= 1);
  }
  for (let i = 1; i < layouts.length; i++) assert.ok(layouts[i - 1].score >= layouts[i].score);
});

test('[tool_3 compose] and [tool_3 translate] produce valid SVG with keyword highlight', () => {
  const m = evaluateContent(all);
  const layout = generateLayouts({ ...all, content_metrics: m })[0];
  const canvas = composeCanvas({ ...all, layout });
  assert.ok(canvas.elements.find((e) => e.id === 'title'));
  assert.equal(canvas.elements.filter((e) => e.id.startsWith('icon_')).length, 3);
  const svg = canvasToSvg(canvas);
  assert.ok(svg.includes('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('font-weight="800" fill="#123456">bike trips</tspan>'));
  assert.ok(!svg.includes('data-id'));
  // balanced tags (rough check)
  assert.equal((svg.match(/<svg/g) || []).length, (svg.match(/<\/svg>/g) || []).length);
});
