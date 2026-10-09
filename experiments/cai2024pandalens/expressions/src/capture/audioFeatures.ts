// ambient_audio: rolling acoustic features from the microphone (Web Audio API).
import type { AudioFeatures } from '../../shared/types.ts';

interface Frame { t: number; rms: number; centroid: number; low: number; mid: number; high: number; zcr: number }

export class AudioMeter {
  private ctx: AudioContext;
  private analyser: AnalyserNode;
  private frames: Frame[] = [];
  private timer: number;
  level = 0;

  constructor(stream: MediaStream) {
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    src.connect(this.analyser);
    this.timer = window.setInterval(() => this.sample(), 200);
  }

  private sample() {
    const a = this.analyser;
    const time = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(time);
    let sum = 0, zc = 0;
    for (let i = 0; i < time.length; i++) {
      sum += time[i] * time[i];
      if (i && (time[i - 1] >= 0) !== (time[i] >= 0)) zc++;
    }
    const rms = Math.sqrt(sum / time.length);
    const freq = new Float32Array(a.frequencyBinCount);
    a.getFloatFrequencyData(freq);
    const binHz = this.ctx.sampleRate / a.fftSize;
    let total = 0, weighted = 0, low = 0, mid = 0, high = 0;
    for (let i = 1; i < freq.length; i++) {
      const p = Math.pow(10, freq[i] / 10); // dB → power
      const f = i * binHz;
      total += p;
      weighted += p * f;
      if (f < 300) low += p; else if (f < 3000) mid += p; else high += p;
    }
    const t = performance.now();
    this.level = rms;
    this.frames.push({
      t, rms,
      centroid: total ? weighted / total : 0,
      low: total ? low / total : 0, mid: total ? mid / total : 0, high: total ? high / total : 0,
      zcr: zc / time.length,
    });
    while (this.frames.length && t - this.frames[0].t > 60_000) this.frames.shift();
  }

  /** Summary of the last `windowMs` milliseconds. */
  summarize(windowMs: number): AudioFeatures | null {
    const now = performance.now();
    const fs = this.frames.filter((f) => now - f.t <= windowMs);
    if (fs.length < 3) return null;
    const mean = (k: keyof Frame) => fs.reduce((s, f) => s + f[k], 0) / fs.length;
    const meanRms = mean('rms');
    const std = Math.sqrt(fs.reduce((s, f) => s + (f.rms - meanRms) ** 2, 0) / fs.length);
    return {
      windowMs,
      meanRms, maxRms: Math.max(...fs.map((f) => f.rms)), rmsStd: std,
      meanCentroidHz: mean('centroid'), lowBand: mean('low'), midBand: mean('mid'), highBand: mean('high'),
      zeroCrossingRate: mean('zcr'),
      activeFraction: fs.filter((f) => f.rms > 0.01).length / fs.length,
    };
  }

  close() {
    clearInterval(this.timer);
    void this.ctx.close();
  }
}
