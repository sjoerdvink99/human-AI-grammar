// Walks every process end to end against the HTTP API with mocked model outputs (MOCK_MODELS=1).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5600 + Math.floor(Math.random() * 300);
const base = `http://localhost:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-'));
let srv;
// 1x1 jpeg
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};

before(async () => {
  srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: dataDir, MOCK_MODELS: '1' }, stdio: 'pipe' });
  await new Promise((res) => srv.stdout.on('data', (d) => String(d).includes('running') && res()));
});
after(() => { srv.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('all processes are reachable', async () => {
  // P1
  const { questions } = await call('POST', '/api/p1/questions', { interviewPrompt: 'hi' });
  assert.ok(questions.length >= 2);
  const { candidateTriggers } = await call('POST', '/api/p1/triggers', { questions, answers: ['my dog'] });
  assert.ok(candidateTriggers.length);
  const prof = await call('PUT', '/api/p1/triggers', { triggers: candidateTriggers });
  assert.equal(prof.triggers.length, candidateTriggers.length);
  // P2
  const { purposes } = await call('POST', '/api/p2/purposes', { purposePrompt: 'x' });
  const p2 = await call('POST', '/api/p2/goal', { purposeChoice: purposes[0] });
  assert.ok(p2.journalGoal);
  const { samples } = await call('POST', '/api/p2/styles');
  const p2b = await call('POST', '/api/p2/style-guide', { styleChoice: samples[0] });
  assert.ok(p2b.styleGuide);
  // P3
  const sense = await call('POST', '/api/p3/sense', { frame: JPG, location: { lat: 1, lon: 2 }, ambient: { features: { rms: 0.1 } }, speech: { transcript: 'wow' } });
  assert.ok(['capture', 'skip'].includes(sense.decision.decision));
  // P4 -> P5
  const { memory } = await call('POST', '/api/p5/moments', { photo: JPG, transcriptHint: 'Lunch with Ana', time: Date.now(), location: { lat: 1, lon: 2 }, trigger: { decision: 'manual' }, ambientFeatures: { rms: 0.05 } });
  assert.ok(memory.entry && memory.followUp);
  assert.equal(memory.moment.voiceTranscript, 'Lunch with Ana');
  // P6
  const r6 = await call('POST', `/api/p6/memories/${memory.id}/reply`, { transcriptHint: 'It was sunny' });
  assert.equal(r6.memory.versions.length, 2);
  // P7
  const { themes } = await call('POST', '/api/p7/themes');
  // mock ids are not real memory ids -> attach one for the test
  const theme = { ...(themes[0] || { id: 'th0', title: 't', description: 'd' }), memoryIds: [memory.id] };
  const { story } = await call('POST', '/api/p7/stories', { themes: [theme] });
  assert.ok(story.story);
  // P8
  const r8 = await call('POST', `/api/p8/stories/${story.id}/edit`, { transcriptHint: 'shorter' });
  assert.equal(r8.story.versions.length, 2);
  // P9
  const page = await fetch(`${base}/api/p9/stories/${story.id}/page`).then((r) => r.text());
  assert.match(page, /<html>/);
  assert.match(page, /\/media\/photo_/);
});
