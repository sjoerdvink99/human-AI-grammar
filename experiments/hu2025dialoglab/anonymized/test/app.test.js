import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoProject } from '../scripts/seed.js';
import { composePackage, composeScenePrompts, validatePackage } from '../lib/compose.js';
import { startSession, selectOutcome, applyOutcome } from '../lib/engine.js';
import { extractLabels, evaluateLabels, translateChart } from '../lib/analysis.js';
import { executePlaytest, evaluatePackage, translateGraph } from '../lib/playtest.js';
import { extractJson } from '../lib/model.js';
import { validateOptions } from '../lib/prompts.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = composePackage(demoProject(), {});

test('tool_1 compose: prompts and package', () => {
  const prompts = composeScenePrompts(demoProject());
  assert.equal(prompts.length, 3);
  assert.match(prompts[0].text, /Mara the merchant/);
  assert.equal(pkg.startSceneId, 'sc-village');
  assert.deepEqual(validatePackage(pkg), []);
  assert.ok(validatePackage({ scenes: [{ id: 'a', placements: [], characters: [], objects: [], exits: [{ to: 'zz' }] }] }).length);
});

test('tool_2 select: rules decide outcomes, including requirements', () => {
  const s = startSession(pkg);
  s.sceneId = 'sc-cave';
  assert.equal(selectOutcome(pkg, s, { objectId: 'p-chest', verb: 'open' }).outcome, 'fail');
  assert.equal(selectOutcome(pkg, s, { objectId: 'p-chest', verb: 'kick' }).outcome, 'nothing');
  s.inventory.push('Rusty key');
  const sel = selectOutcome(pkg, s, { objectId: 'p-chest', verb: 'open' });
  assert.equal(sel.outcome, 'goto');
  applyOutcome(s, pkg, sel);
  assert.equal(s.sceneId, 'sc-beach');
  assert.equal(s.ended, true);
});

test('tool_4: extract, evaluate, translate', () => {
  const labels = extractLabels([{ id: 'a', sessionId: 's', speaker: 'Player', kind: 'player', sceneId: 'x', text: 'I love this warm place?' }, { id: 'b', sessionId: 's', speaker: 'Ghost', kind: 'dialogue', sceneId: 'x', text: 'Fear the dark.' }]);
  assert.equal(labels[0].questions, 1);
  assert.ok(labels[0].sentiment > 0 && labels[1].sentiment < 0);
  const stats = evaluateLabels(labels);
  assert.equal(stats.passages, 2);
  assert.match(translateChart(stats), /<svg/);
});

test('process 8: playtest finds ending via item and flags dead ends', () => {
  const run = executePlaytest(pkg);
  assert.deepEqual(run.endingsReached, ['sc-beach']);
  const ev = evaluatePackage(pkg, run);
  assert.equal(ev.errors, 0);
  const broken = structuredClone(pkg);
  broken.scenes[1].objects[0].interactions = [];
  broken.scenes[1].exits = [];
  const ev2 = evaluatePackage(broken, executePlaytest(broken));
  assert.ok(ev2.issues.some((i) => /dead end/.test(i.text)));
  assert.ok(ev2.issues.some((i) => /no ending is reachable/.test(i.text)));
  assert.match(translateGraph(broken, ev2), /<svg/);
});

test('model output validation', () => {
  assert.deepEqual(extractJson('sure: {"options":["a","b"]} ok'), { options: ['a', 'b'] });
  assert.throws(() => validateOptions({ options: ['only one'] }));
});

test('API walk-through of processes 1–8 with a stub model', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sysx-'));
  process.env.DATA_DIR = dir;
  process.env.CLAUDE_BIN = path.join(here, 'fake-claude.sh');
  const { createServer } = await import(`../server.js?t=${Date.now()}`);
  const srv = createServer().listen(0);
  const base = `http://localhost:${srv.address().port}`;
  const call = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
  try {
    const lib = await call('GET', '/api/library');
    assert.ok(lib.r1.length && lib.r2.length);
    const compiled = await call('POST', '/api/compile', { project: demoProject() });
    assert.equal(compiled.scenes[0].background, '/assets/bg-village.svg');
    let { session } = await call('POST', '/api/play/start');
    ({ session } = await call('POST', '/api/play/narrate', { sessionId: session.id }));
    assert.equal(session.transcript.at(-1).kind, 'narration');
    ({ session } = await call('POST', '/api/play/write', { sessionId: session.id, text: 'I wave.' }));
    const opts = await call('POST', '/api/play/talk/options', { sessionId: session.id, characterId: 'p-merchant' });
    assert.equal(opts.options.length, 3);
    ({ session } = await call('POST', '/api/play/talk/say', { sessionId: session.id, characterId: 'p-merchant', line: opts.options[1] }));
    assert.equal(session.dialogue.history.length, 2);
    let out = await call('POST', '/api/play/interact', { sessionId: session.id, objectId: 'p-key', verb: 'take' });
    assert.equal(out.outcome, 'take');
    out = await call('POST', '/api/play/interact', { sessionId: session.id, exitTo: 'sc-cave' });
    assert.equal(out.moved, true);
    const sessions = await call('GET', '/api/sessions');
    const refs = sessions[0].transcript.filter((l) => l.kind !== 'system').map((l) => ({ sessionId: sessions[0].id, lineId: l.id }));
    const an = await call('POST', '/api/review/analyze', { passages: refs });
    assert.ok(an.stats.passages > 3);
    const ask = await call('POST', '/api/review/ask', { passages: refs, stats: an.stats, question: 'How is pacing?' });
    assert.ok(ask.answer);
    const t = await call('POST', '/api/test');
    assert.equal(t.evaluation.errors, 0);
    const bad = structuredClone(compiled); bad.startSceneId = 'nope';
    await assert.rejects(call('PUT', '/api/package', { package: bad }));
    await call('PUT', '/api/package', { package: compiled });
  } finally {
    srv.close();
  }
});
