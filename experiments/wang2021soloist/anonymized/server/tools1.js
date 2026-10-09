// tool_1 — deterministic server-side audio tools (extraction, separation filters,
// segmentation, YIN pitch candidates). Uses the ffmpeg binary from ffmpeg-static.
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

function ffmpeg(args, { capture = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    const chunks = [];
    let err = '';
    child.stdout.on('data', (d) => capture && chunks.push(d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg: ${err.slice(0, 400)}`))));
  });
}

/** tool_1 extract (r1 → r2): audio track of the video, stereo 44.1 kHz WAV. */
export async function extractAudio(videoPath, wavPath) {
  await ffmpeg(['-i', videoPath, '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', wavPath]);
}

/** Decode any audio file to Float32 PCM. Returns interleaved samples if channels=2. */
export async function readPcm(path, { sampleRate = 16000, channels = 1 } = {}) {
  const buf = await ffmpeg(['-i', path, '-f', 'f32le', '-ac', String(channels), '-ar', String(sampleRate), 'pipe:1'], { capture: true });
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Float32Array(ab);
}

export async function probeDuration(path) {
  const pcm = await readPcm(path, { sampleRate: 8000, channels: 1 });
  return pcm.length / 8000;
}

// ---------- spectral features (input for model_1 decompose) ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

const BANDS = [[20, 150], [150, 300], [300, 1000], [1000, 3000], [3000, 6000], [6000, 11000]];

/** Compact numeric description of the mixture (r2) handed to model_1. */
export async function audioFeatures(wavPath) {
  const sr = 22050;
  const st = await readPcm(wavPath, { sampleRate: sr, channels: 2 });
  const n = st.length / 2;
  let ll = 0, rr = 0, lr = 0, mid2 = 0, side2 = 0;
  for (let i = 0; i < n; i++) {
    const l = st[2 * i], r = st[2 * i + 1];
    ll += l * l; rr += r * r; lr += l * r;
    const m = (l + r) / 2, s = (l - r) / 2;
    mid2 += m * m; side2 += s * s;
  }
  const N = 2048;
  const midBands = new Array(BANDS.length).fill(0);
  const sideBands = new Array(BANDS.length).fill(0);
  const frames = Math.min(300, Math.floor(n / N));
  for (let f = 0; f < frames; f++) {
    const off = Math.floor(((f + 0.5) / frames) * (n - N));
    for (const [which, acc] of [['m', midBands], ['s', sideBands]]) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let k = 0; k < N; k++) {
        const l = st[2 * (off + k)], r = st[2 * (off + k) + 1];
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / N);
        re[k] = (which === 'm' ? (l + r) / 2 : (l - r) / 2) * w;
      }
      fft(re, im);
      for (let k = 1; k < N / 2; k++) {
        const hz = (k * sr) / N;
        const b = BANDS.findIndex(([lo, hi]) => hz >= lo && hz < hi);
        if (b >= 0) acc[b] += re[k] * re[k] + im[k] * im[k];
      }
    }
  }
  const db = (x) => +(10 * Math.log10(x + 1e-12)).toFixed(1);
  const total = midBands.reduce((a, b) => a + b, 0) + sideBands.reduce((a, b) => a + b, 0);
  return {
    durationSec: +(n / sr).toFixed(1),
    lrCorrelation: +(lr / Math.sqrt(ll * rr + 1e-12)).toFixed(3),
    sideToMidDb: db(side2 / (mid2 + 1e-12)),
    bands: BANDS.map(([lo, hi], i) => ({
      band: `${lo}-${hi}Hz`,
      midShareDb: db(midBands[i] / total),
      sideShareDb: db(sideBands[i] / total),
    })),
  };
}

/** Applies a separation plan from model_1 (r2 → r3 vocals + r4 accompaniment). */
export async function applySeparation(plan, mixPath, vocalsPath, accPath) {
  const { vocal_low_hz: lo, vocal_high_hz: hi, side_gain: sg, vocal_gain: vg } = plan;
  const graph = [
    '[0:a]asplit=3[a][b][c]',
    `[a]pan=mono|c0=0.5*c0+0.5*c1,highpass=f=${lo}:poles=2,highpass=f=${lo},lowpass=f=${hi},lowpass=f=${hi},volume=${vg}[voc]`,
    '[b]pan=mono|c0=0.5*c0+0.5*c1,asplit=2[m1][m2]',
    `[m1]lowpass=f=${lo}[lo]`,
    `[m2]highpass=f=${hi}[hi]`,
    `[c]pan=mono|c0=0.5*c0-0.5*c1,volume=${sg}[side]`,
    '[lo][hi][side]amix=inputs=3:normalize=0,pan=stereo|c0=c0|c1=c0[acc]',
  ].join(';');
  await ffmpeg(['-i', mixPath, '-filter_complex', graph,
    '-map', '[voc]', '-ar', '44100', '-c:a', 'pcm_s16le', vocalsPath,
    '-map', '[acc]', '-ar', '44100', '-c:a', 'pcm_s16le', accPath]);
}

/** tool_1 extract (r3 → r5*): phrase segments from vocal energy. */
export function extractSegments(pcm, sr, { frame = 0.02, minGap = 0.35, minLen = 0.6, maxLen = 12 } = {}) {
  const hop = Math.round(frame * sr);
  const db = [];
  for (let i = 0; i + hop <= pcm.length; i += hop) {
    let s = 0;
    for (let k = 0; k < hop; k++) s += pcm[i + k] * pcm[i + k];
    db.push(10 * Math.log10(s / hop + 1e-12));
  }
  if (!db.length) return [];
  const sorted = [...db].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(0.95 * (sorted.length - 1))];
  const thr = Math.max(p95 - 22, -55);
  let runs = [];
  let cur = null;
  db.forEach((v, i) => {
    if (v >= thr) { if (!cur) cur = { a: i, b: i }; else cur.b = i; }
    else if (cur) { runs.push(cur); cur = null; }
  });
  if (cur) runs.push(cur);
  // merge short gaps
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && (r.a - last.b) * frame < minGap) last.b = r.b; else merged.push({ ...r });
  }
  runs = merged.filter((r) => (r.b - r.a + 1) * frame >= minLen);
  // split overly long runs at their quietest frame (recursively)
  const split = (r) => {
    if ((r.b - r.a + 1) * frame <= maxLen) return [r];
    const lo = r.a + Math.floor((r.b - r.a) * 0.25), hiI = r.a + Math.floor((r.b - r.a) * 0.75);
    let best = lo;
    for (let i = lo; i <= hiI; i++) if (db[i] < db[best]) best = i;
    return [...split({ a: r.a, b: best }), ...split({ a: best + 1, b: r.b })];
  };
  runs = runs.flatMap(split);
  const dur = pcm.length / sr;
  return runs.map((r, i) => ({
    id: `s${i + 1}`,
    start: +Math.max(0, r.a * frame - 0.1).toFixed(2),
    end: +Math.min(dur, (r.b + 1) * frame + 0.1).toFixed(2),
  }));
}

/**
 * YIN pitch candidates for [start,end). Returns hz (0 = unvoiced) and an
 * aperiodicity value per frame (lower = more confident).
 */
export function yin(pcm, sr, start, end, { hop = 0.02, fmin = 75, fmax = 1000, threshold = 0.15 } = {}) {
  const W = Math.round(0.04 * sr);
  const tauMin = Math.floor(sr / fmax);
  const tauMax = Math.min(Math.ceil(sr / fmin), W - 1);
  const hopN = Math.round(hop * sr);
  const a = Math.max(0, Math.round(start * sr));
  const b = Math.min(pcm.length - W - tauMax, Math.round(end * sr));
  const hz = [];
  const ap = [];
  const d = new Float64Array(tauMax + 1);
  for (let i = a; i < b; i += hopN) {
    let energy = 0;
    for (let k = 0; k < W; k++) energy += pcm[i + k] * pcm[i + k];
    if (energy / W < 1e-6) { hz.push(0); ap.push(1); continue; }
    d[0] = 1;
    let run = 0;
    let found = -1;
    for (let tau = 1; tau <= tauMax; tau++) {
      let s = 0;
      for (let k = 0; k < W; k++) { const x = pcm[i + k] - pcm[i + k + tau]; s += x * x; }
      run += s;
      d[tau] = run > 0 ? (s * tau) / run : 1;
    }
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (d[tau] < threshold) {
        while (tau + 1 <= tauMax && d[tau + 1] < d[tau]) tau++;
        found = tau; break;
      }
    }
    if (found < 0) { hz.push(0); ap.push(1); continue; }
    // parabolic interpolation
    let t = found;
    if (found > 1 && found < tauMax) {
      const s0 = d[found - 1], s1 = d[found], s2 = d[found + 1];
      const den = s0 + s2 - 2 * s1;
      if (den !== 0) t = found + (s0 - s2) / (2 * den);
    }
    hz.push(+(sr / t).toFixed(2));
    ap.push(+d[found].toFixed(3));
  }
  return { t0: +((a / sr) - start).toFixed(3), hop, hz, ap };
}
