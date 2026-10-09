import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { extractAudioFeatures, parseWav } from '../src/server/tool1.ts';
import { parseTranscript } from '../src/server/models.ts';
import { extractJson } from '../src/server/llm.ts';
import { parsePositionsCsv } from '../src/shared/csv.ts';
import { emptyState, type SessionState } from '../src/shared/types.ts';
import { composeMap, derive, executeCompare, executeMoment, extractActCounts, extractMovement, extractProximity, selectWindow } from '../src/shared/tool2.ts';

function wav(samples: number[], rate = 8000): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => b.writeInt16LE(Math.round(s * 32767), 44 + i * 2));
  return b;
}

const state = (): SessionState => {
  const s = emptyState();
  s.positions = parsePositionsCsv('time,participant,x,y\n0,a,0,0\n0,b,1,0\n1,a,1,0\n1,b,1.5,0\n2,a,2,0\n2,b,5,0\n3,a,2,0\n3,b,5,0');
  s.audioFeatures = [0, 0.5, 1, 1.5, 2, 2.5].flatMap((t) => [
    { t, participant: 'a', rms: 1, speaking: t < 1 },
    { t, participant: 'b', rms: 0, speaking: false },
  ]);
  s.utterances = [
    { id: 'a-0', participant: 'a', start: 0, end: 0.9, text: 'Can you help?' },
    { id: 'b-0', participant: 'b', start: 2, end: 2.5, text: 'Sure.' },
  ];
  s.utteranceLabels = [{ utteranceId: 'a-0', act: 'question' }, { utteranceId: 'b-0', act: 'acknowledgement' }];
  return s;
};

describe('tool_1 extract (P3)', () => {
  it('parses WAV and flags loud windows as speaking', () => {
    const rate = 8000;
    const sig = Array.from({ length: rate * 4 }, (_, i) => (i > rate && i < rate * 2 ? Math.sin(i / 3) * 0.5 : 0.001));
    const pcm = parseWav(wav(sig, rate));
    expect(pcm.sampleRate).toBe(rate);
    const f = extractAudioFeatures('a', pcm);
    expect(f).toHaveLength(8);
    expect(f.filter((r) => r.speaking).map((r) => r.t)).toEqual([1, 1.5]);
  });
  it('reads the generated sample if present', () => {
    const p = 'data/sample/audio/ana.wav';
    if (!fs.existsSync(p)) return;
    const f = extractAudioFeatures('ana', parseWav(fs.readFileSync(p)));
    expect(f.some((r) => r.speaking)).toBe(true);
  });
});

describe('model helpers', () => {
  it('parses SRT and JSON transcripts', () => {
    expect(parseTranscript('1\n00:00:01,500 --> 00:00:03,000\nhello there\n', 'srt')).toEqual([{ start: 1.5, end: 3, text: 'hello there' }]);
    expect(parseTranscript('{"segments":[{"start":1,"end":2,"text":" hi "}]}', 'json')).toEqual([{ start: 1, end: 2, text: 'hi' }]);
  });
  it('extracts JSON from fenced model output', () => {
    expect(extractJson('Here:\n```json\n{"labels":[]}\n```')).toEqual({ labels: [] });
  });
});

describe('tool_2', () => {
  it('extracts movement (P4)', () => {
    const m = extractMovement(state().positions);
    expect(m.find((r) => r.participant === 'b' && r.t === 2)!.speed).toBeCloseTo(3.5 / 2);
  });
  it('composes map with speech points (P5)', () => {
    const s = state();
    const map = composeMap(s.positions, s.audioFeatures);
    expect(map.trails.a).toHaveLength(4);
    expect(map.speech.map((q) => q.participant)).toEqual(['a', 'a']);
  });
  it('extracts proximity (P6)', () => {
    const s = state();
    const [e] = extractProximity(s.positions, s.audioFeatures);
    expect(e).toMatchObject({ a: 'a', b: 'b', closeSeconds: 2, talkWhileCloseSeconds: 1 });
  });
  it('counts dialogue acts (P7)', () => {
    const s = state();
    expect(extractActCounts(s.utterances, s.utteranceLabels)).toHaveLength(2);
  });
  it('selects a window across all views (P8)', () => {
    const s = state();
    const { filtered, detail } = selectWindow(s, { start: 2, end: 3, source: 'brush' });
    expect(filtered.acts.map((r) => r.act)).toEqual(['acknowledgement']);
    expect(detail.utterances.map((u) => u.id)).toEqual(['b-0']);
    expect(derive(s).acts).toHaveLength(2);
  });
  it('executes comparisons (P9/P10) and moments (P11)', () => {
    const s = state();
    const [c] = executeCompare(s, [{ kind: 'participant', id: 'a' }]);
    expect(c.speakingSeconds).toBe(1);
    expect(c.acts.question).toBe(1);
    const m = executeMoment(s, { time: 0.5, utteranceId: 'a-0' });
    expect(m.positions.find((p) => p.participant === 'a')).toMatchObject({ x: 0.5, speaking: true });
    expect(m.utterance?.act).toBe('question');
  });
});
