import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.MOCK_MODEL = '1';
process.env.DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'sss-'));
const p1 = await import('../server/process1.js');
const tools = await import('../server/tools.js');
const audio = await import('../server/audio.js');
const schemas = await import('../server/schemas.js');

test('r11 is enforced against the fixed instrument set', () => {
  assert.equal(schemas.validateInstrument('Flute.'), 'flute');
  assert.throws(() => schemas.validateInstrument('kazoo'));
  assert.throws(() => schemas.validateInstrument('piano or flute'));
});

test('score validation checks beat totals and ranges', () => {
  assert.throws(() => schemas.validateScore({ melody: [{ note: 'C4', beats: 1 }], bass: [{ note: 'C3', beats: 16 }] }, 16));
  assert.throws(() => schemas.validateScore({ melody: [{ note: 'C9', beats: 16 }], bass: [{ note: 'C3', beats: 16 }] }, 16));
});

test('pitch tracker recovers a synthesised tone', () => {
  const buf = new Float32Array(audio.SR);
  audio.addNote(buf, 'flute', audio.midiToHz(69), 0, 0.9, 0.5);
  const notes = audio.segmentNotes(audio.trackPitch(buf));
  assert.ok(notes.some(n => n.midi === 69), JSON.stringify(notes));
});

test('process 1 and process 2 end to end (mock model)', async () => {
  const runId = 'test-run-0001';
  const r1 = 'a fox at dusk';
  const qa = [];
  for (let i = 0; i < 3; i++) qa.push({ q: await p1.askQuestion({ r1, qa }), a: 'answer ' + i });
  const r8 = await p1.composeBrief({ r1, qa });
  const r9 = await p1.expandPicturePrompt({ r8 });
  const r10 = await p1.expandMusicBrief({ r8, r9 });
  const r11 = await p1.selectInstrument({ r8, r9, r10 });
  assert.ok(schemas.INSTRUMENTS.includes(r11));
  const r12 = await p1.generatePicture({ r9, r10, r11 });
  const { r13 } = await tools.rasterize(runId, r12);
  assert.match(r13, /r13\.png$/);
  await p1.generateMusic({ runId, r10, r11 });
  const { r15 } = await tools.encodeAudio(runId);
  const { r16 } = await tools.composeCard(runId, { r11, title: r8.title });
  assert.equal(r16.instrument, r11);
  const hum = new Float32Array(audio.SR * 2);
  audio.addNote(hum, 'flute', 220, 0.1, 0.8, 0.5); audio.addNote(hum, 'flute', 330, 1, 0.8, 0.5);
  for (const take of [1, 2]) {
    const out = await tools.duet(runId, audio.encodeWav(hum), take);
    assert.ok(out.notes >= 2);
    await fs.access(path.join(process.env.DATA_DIR, runId, `r18_${take}.wav`));
  }
});
