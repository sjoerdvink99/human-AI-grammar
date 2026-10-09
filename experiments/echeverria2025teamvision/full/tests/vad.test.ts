import { describe, expect, it } from 'vitest';
import { detectSpeech } from '../server/vad.ts';

function synth(sr: number, dur: number, speech: Array<[number, number, number]>) {
  const x = new Float32Array(sr * dur);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.003;
  for (const [s, e, amp] of speech) for (let i = Math.floor(s * sr); i < e * sr; i++) x[i] += amp * Math.sin((2 * Math.PI * 220 * i) / sr);
  return x;
}

describe('tool_1 voice activity detection', () => {
  it('finds own speech and ignores quiet cross-talk', () => {
    const sr = 16000;
    // own speech at 1–2 s and 5–6.5 s, cross-talk (−27 dB) at 3–4 s
    const x = synth(sr, 8, [[1, 2, 0.5], [3, 4, 0.022], [5, 6.5, 0.5]]);
    const segs = detectSpeech(x, sr);
    expect(segs).toHaveLength(2);
    expect(segs[0].start).toBeCloseTo(1, 0);
    expect(segs[1].end).toBeCloseTo(6.5, 0);
  });
  it('bridges short pauses inside an utterance', () => {
    const sr = 16000;
    const segs = detectSpeech(synth(sr, 4, [[0.5, 1.2, 0.4], [1.4, 2.0, 0.4]]), sr);
    expect(segs).toHaveLength(1);
  });
});
