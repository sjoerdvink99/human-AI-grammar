import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composePlan, translateTypology, matchPrecedents, composeFeatures, composeDescribePrompt, composeProgramPrompt, buildReport } from '../server/tools.js';
import { validateFeatures, validateTypology, validateRooms, validateItems, sanitizeSvg, validateBrief } from '../server/schemas.js';
import { extractJson } from '../server/model.js';

const rooms = [{ id: 'room1', name: 'Living', type: 'living', x: 0, y: 0, w: 6, h: 5 }, { id: 'room2', name: 'Bed', type: 'bedroom', x: 6, y: 0, w: 4, h: 5 }];
const feats = { area: 120, aspectRatio: 1.5, compactness: 0.7, corners: 4, openness: 0.5, privacy: 0.6, roomCount: 6 };

test('composePlan uses the room envelope when no footprint is given (P6)', () => {
  const p = composePlan({ rooms, items: [] }, { id: 'r17_1' });
  assert.equal(p.envelope, true);
  assert.deepEqual(p.footprint[2], { x: 10, y: 5 });
});

test('translateTypology maps every label to numeric targets', () => {
  for (const t of ['linear', 'L-shaped', 'courtyard', 'compact', 'open-plan', 'split-wing']) assert.ok(translateTypology(t).circulationPct >= 0);
  assert.throws(() => translateTypology('igloo'));
});

test('matchPrecedents returns k nearest sorted by distance and composeFeatures blends them', () => {
  const m = matchPrecedents(feats, 3);
  assert.equal(m.length, 3);
  assert.ok(m[0].distance <= m[1].distance && m[1].distance <= m[2].distance);
  const f = composeFeatures(m);
  assert.deepEqual(validateFeatures(f), f);
  assert.equal(Number.isInteger(f.corners), true);
});

test('validators enforce representation constraints', () => {
  assert.throws(() => validateFeatures({ area: 1 }));
  assert.equal(validateFeatures({ ...feats, compactness: 3 }).compactness, 1);
  assert.equal(validateTypology({ typology: 'l-shaped' }).typology, 'L-shaped');
  assert.throws(() => validateTypology({ typology: 'dome' }));
  const r = validateRooms([{ name: 'X', type: 'weird', x: -5, y: 50, w: 100, h: 2 }], { minX: 0, minY: 0, maxX: 10, maxY: 8 });
  assert.equal(r[0].type, 'living');
  assert.ok(r[0].x >= 0 && r[0].x + r[0].w <= 10 && r[0].y + r[0].h <= 8);
  assert.equal(validateItems({ items: [{ kind: 'rocket' }, { kind: 'bed', x: 1, y: 1, w: 2, h: 1.6 }] }, { minX: 0, minY: 0, maxX: 10, maxY: 8 }).length, 1);
  assert.equal(validateBrief({ rooms: 'a, b' }).rooms.length, 2);
});

test('sanitizeSvg strips scripts and handlers', () => {
  const s = sanitizeSvg('x<svg onload="alert(1)"><script>alert(1)</script><rect/></svg>y');
  assert.ok(s.startsWith('<svg') && !s.includes('script') && !s.includes('onload'));
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a":[1,"}"]}\n```'), { a: [1, '}'] });
  assert.deepEqual(extractJson('sure {"b":2} done'), { b: 2 });
});

test('prompt composers include only the provided representations', () => {
  const plan = composePlan({ rooms, items: [] }, { id: 'r8_1' });
  const withBrief = composeDescribePrompt({ plan, typology: 'compact', targets: translateTypology('compact'), brief: { title: 'T' } });
  const without = composeDescribePrompt({ plan, typology: 'compact', targets: translateTypology('compact') });
  assert.ok(withBrief.text.includes('Design brief'));
  assert.ok(!without.text.includes('Design brief'));
  assert.ok(withBrief.planSvg.startsWith('<svg'));
  assert.ok(composeProgramPrompt({ brief: { title: 'T' }, idea: 'cosy' }).includes('cosy'));
  assert.ok(buildReport({ plan, description: 'Nice <b>' }).includes('Nice &lt;b&gt;'));
});
