import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpeech, extractSpeechActivity } from '../server/tools/speech.js';
import { writeWav } from '../server/tools/wav.js';
import {
  extractPriorityBehaviours, extractSpeakingInteractions, extractCodeCooccurrences, clipToInterval,
  translatePriorityChart, composeWardMap, translateSociogram, translateCommunicationNetwork, parsePositionCsv,
} from '../server/tools/analytics.js';
import { validateCodes, buildCodingPrompt, SPEECH_CODE_SCHEME } from '../server/pipeline.js';
import { parseJsonReply } from '../server/model.js';

const layout = { width: 10, height: 10, zones: [{ id: 'b1', name: 'Bed 1', x: 0, y: 0, w: 3, h: 3, priority: true }, { id: 'st', name: 'Station', x: 6, y: 6, w: 3, h: 3, priority: false }] };

test('VAD finds a tone burst in noise', () => {
  const sr = 8000, s = new Float32Array(sr * 5);
  for (let i = 0; i < s.length; i++) s[i] = (Math.random() - 0.5) * 0.004;
  for (let i = sr * 2; i < sr * 3; i++) s[i] += 0.3 * Math.sin(i / 3);
  const segs = detectSpeech(s, sr);
  assert.equal(segs.length, 1);
  assert.ok(Math.abs(segs[0].start - 2) < 0.1 && Math.abs(segs[0].end - 3) < 0.1);
  const rows = extractSpeechActivity([{ nurse: 'A', buffer: writeWav(s, sr) }]);
  assert.equal(rows[0].nurse, 'A');
});

const pos = [];
for (let t = 0; t <= 10; t++) {
  pos.push({ t, nurse: 'A', x: 1, y: 1 });
  pos.push({ t, nurse: 'B', x: t < 5 ? 1.5 : 7, y: t < 5 ? 1.5 : 7 });
}

test('priority behaviours: time per zone sums to 1', () => {
  const rows = extractPriorityBehaviours(pos, layout);
  const a = rows.filter((r) => r.nurse === 'A');
  assert.equal(a.length, 1);
  assert.equal(a[0].priority, true);
  const b = rows.filter((r) => r.nurse === 'B');
  assert.ok(Math.abs(b.reduce((s, r) => s + r.share, 0) - 1) < 0.01);
  assert.match(translatePriorityChart(rows, layout, null), /^<svg/);
});

test('speaking interactions count only proximity while speaking', () => {
  const speech = [{ nurse: 'A', start: 1, end: 3 }, { nurse: 'A', start: 6, end: 8 }];
  const e = extractSpeakingInteractions(pos, speech);
  assert.deepEqual(e, [{ from: 'A', to: 'B', seconds: 2 }]);
  assert.match(translateSociogram(e, speech, ['A', 'B'], null), /A → B/);
  assert.match(composeWardMap(pos, speech, layout, null, null), /<circle/);
});

test('co-occurrence uses a moving window', () => {
  const tr = [1, 2, 3, 4].map((i) => ({ id: `u${i}`, start: i }));
  const codes = [['u1', 'Question'], ['u2', 'Information sharing'], ['u3', 'Question'], ['u4', 'Escalation']].map(([utteranceId, code]) => ({ utteranceId, code }));
  const c = extractCodeCooccurrences(tr, codes, { window: 2 });
  assert.equal(c.frequencies.Question, 2);
  const qi = c.edges.find((e) => e.a === 'Information sharing' && e.b === 'Question');
  assert.equal(qi.count, 2);
  assert.match(translateCommunicationNetwork(c, SPEECH_CODE_SCHEME, null), /Question \(2\)/);
});

test('interval clipping', () => {
  const c = clipToInterval({ positionData: pos, speechActivity: [{ nurse: 'A', start: 1, end: 6 }], transcripts: [{ id: 'x', start: 2 }, { id: 'y', start: 9 }] }, { start: 4, end: 8 });
  assert.ok(c.positionData.every((r) => r.t >= 4 && r.t <= 8));
  assert.deepEqual(c.speechActivity, [{ nurse: 'A', start: 4, end: 6 }]);
  assert.equal(c.transcripts.length, 0);
});

test('model_2 output validation enforces the fixed scheme', () => {
  const batch = [{ id: 'a', nurse: 'A', start: 0, text: 'hi' }, { id: 'b', nurse: 'B', start: 1, text: 'call MET' }];
  const v = validateCodes({ codes: [{ id: 'a', code: 'Question' }, { id: 'b', code: 'Panic' }] }, batch);
  assert.deepEqual(v.ok, [{ utteranceId: 'a', code: 'Question' }]);
  assert.deepEqual(v.missing, ['b']);
  assert.match(buildCodingPrompt(batch), /Closed-loop confirmation/);
  assert.deepEqual(parseJsonReply('```json\n{"codes":[]}\n```'), { codes: [] });
});

test('position CSV parsing', () => {
  const rows = parsePositionCsv('time,nurse,x,y\n0,A,1,2\nbad\n1,A,1.5,2');
  assert.equal(rows.length, 2);
  assert.throws(() => parsePositionCsv('a,b\n1,2'));
});
