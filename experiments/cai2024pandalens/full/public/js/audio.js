// Microphone feature extraction (deterministic): ambient_audio and speech prosody summaries.
let ctx, analyser, timeBuf, freqBuf, prevSpec;
const frames = []; // rolling window of per-100ms feature frames
const WINDOW_MS = 6000;

export async function startAudio(stream) {
  ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  src.connect(analyser);
  timeBuf = new Float32Array(analyser.fftSize);
  freqBuf = new Float32Array(analyser.frequencyBinCount);
  setInterval(sample, 100);
}

function pitch(buf, sr) {
  // autocorrelation pitch estimate in 80–400 Hz
  const minLag = Math.floor(sr / 400), maxLag = Math.floor(sr / 80);
  let best = 0, bestLag = 0, energy = 0;
  for (let i = 0; i < buf.length; i++) energy += buf[i] * buf[i];
  if (energy < 1e-4) return null;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i < buf.length - lag; i++) s += buf[i] * buf[i + lag];
    if (s > best) { best = s; bestLag = lag; }
  }
  return best / energy > 0.5 ? sr / bestLag : null;
}

function sample() {
  analyser.getFloatTimeDomainData(timeBuf);
  analyser.getFloatFrequencyData(freqBuf);
  const sr = ctx.sampleRate, n = timeBuf.length;
  let sq = 0, zc = 0;
  for (let i = 0; i < n; i++) { sq += timeBuf[i] ** 2; if (i && (timeBuf[i] >= 0) !== (timeBuf[i - 1] >= 0)) zc++; }
  const rms = Math.sqrt(sq / n);
  const binHz = sr / analyser.fftSize;
  let tot = 0, cen = 0, low = 0, mid = 0, high = 0, flux = 0;
  const spec = new Float32Array(freqBuf.length);
  for (let i = 0; i < freqBuf.length; i++) {
    const p = Math.pow(10, freqBuf[i] / 10); spec[i] = p;
    const f = i * binHz; tot += p; cen += p * f;
    if (f < 300) low += p; else if (f < 2000) mid += p; else high += p;
    if (prevSpec) flux += Math.max(0, Math.sqrt(p) - Math.sqrt(prevSpec[i]));
  }
  prevSpec = spec;
  frames.push({ t: Date.now(), rms, zcr: zc / n, centroid: tot ? cen / tot : 0, low: low / (tot || 1), mid: mid / (tot || 1), high: high / (tot || 1), flux, pitch: rms > 0.01 ? pitch(timeBuf, sr) : null });
  const cut = Date.now() - WINDOW_MS;
  while (frames.length && frames[0].t < cut) frames.shift();
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const r = (x, d = 3) => +x.toFixed(d);

/** ambient_audio: summary of the last few seconds of environmental sound */
export function ambientFeatures(transcriptSnippet = '') {
  if (!frames.length) return null;
  const fl = frames.map((f) => f.flux);
  const fm = mean(fl), fs = std(fl);
  return {
    seconds: r((frames.at(-1).t - frames[0].t) / 1000, 1),
    rms: r(mean(frames.map((f) => f.rms))), rmsMax: r(Math.max(...frames.map((f) => f.rms))),
    zcr: r(mean(frames.map((f) => f.zcr))),
    centroidHz: Math.round(mean(frames.map((f) => f.centroid))),
    bands: { low: r(mean(frames.map((f) => f.low)), 2), mid: r(mean(frames.map((f) => f.mid)), 2), high: r(mean(frames.map((f) => f.high)), 2) },
    flux: r(fm, 2),
    onsets: r(fl.filter((x) => x > fm + 2 * fs).length / Math.max(1, frames.length / 10), 2),
    voiced: r(frames.filter((f) => f.pitch).length / frames.length, 2),
    transcriptSnippet: transcriptSnippet.slice(-160),
  };
}

/** speech: prosody of the user's voice plus their recent words */
export function speechFeatures(transcript = '') {
  if (!frames.length) return { transcript, voiced: 0 };
  const voiced = frames.filter((f) => f.pitch);
  return {
    transcript,
    voiced: r(voiced.length / frames.length, 2),
    pitchHz: voiced.length ? Math.round(mean(voiced.map((f) => f.pitch))) : null,
    pitchStd: voiced.length ? Math.round(std(voiced.map((f) => f.pitch))) : null,
    rms: r(mean(voiced.map((f) => f.rms))),
  };
}

export const level = () => (frames.length ? frames.at(-1).rms : 0);
