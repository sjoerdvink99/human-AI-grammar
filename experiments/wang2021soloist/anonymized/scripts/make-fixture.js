// Generates a synthetic "music video" for testing: a centre-panned voice-like melody
// with repeated (and transposed) phrases, a side-panned accompaniment, and a test-pattern video.
// Usage: node scripts/make-fixture.js [out.mp4]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

const out = process.argv[2] || 'fixture.mp4';
const sr = 44100;
const phraseA = [[60, 0.5], [62, 0.5], [64, 0.5], [60, 0.8]];
const phraseB = phraseA.map(([m, d]) => [m + 2, d]);
const phraseC = [[67, 0.6], [65, 0.4], [64, 0.4], [62, 0.9]];
const layout = [[1.0, phraseA], [4.5, phraseC], [8.0, phraseB], [11.5, phraseA]];
const dur = 15;
const L = new Float32Array(dur * sr), R = new Float32Array(dur * sr);
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

for (const [t0, phrase] of layout) {
  let t = t0;
  for (const [m, d] of phrase) {
    const a = Math.round(t * sr), n = Math.round(d * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const env = Math.min(1, i / 800, (n - i) / 800);
      const f = hz(m) * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * (i / sr)));
      ph += (2 * Math.PI * f) / sr;
      const v = 0.18 * env * (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph));
      L[a + i] += v; R[a + i] += v;
    }
    t += d + 0.05;
  }
}
// accompaniment: chords mostly in the stereo side channel
const chords = [[48, 52, 55], [53, 57, 60], [55, 59, 62], [48, 52, 55]];
for (let c = 0; c < dur / 2; c++) {
  const ch = chords[c % chords.length];
  const a = c * 2 * sr;
  for (let i = 0; i < 2 * sr && a + i < L.length; i++) {
    const env = Math.exp((-i / sr) * 1.2) * 0.07;
    let v = 0;
    for (const m of ch) v += Math.sin((2 * Math.PI * hz(m) * i) / sr);
    L[a + i] += env * v; R[a + i] -= env * v * 0.8;
  }
}
const pcm = Buffer.alloc(L.length * 4);
for (let i = 0; i < L.length; i++) {
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 30000), i * 4);
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 30000), i * 4 + 2);
}
const raw = path.join(os.tmpdir(), `fixture-${process.pid}.raw`);
fs.writeFileSync(raw, pcm);
const r = spawnSync(ffmpegPath, ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', String(sr), '-ac', '2', '-i', raw,
  '-f', 'lavfi', '-i', `testsrc=size=640x360:rate=25:duration=${dur}`, '-shortest',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out], { stdio: 'inherit' });
fs.unlinkSync(raw);
process.exit(r.status ?? 1);
