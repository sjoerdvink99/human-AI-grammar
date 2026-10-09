// Formant vocoder: renders the model's speech score (phonemes + prosody + voice parameters) to samples.
// It is deterministic and only turns the model output into a waveform.

export const SAMPLE_RATE = 22050;

export const PHONEMES = [
  'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW',
  'B', 'CH', 'D', 'DH', 'F', 'G', 'HH', 'JH', 'K', 'L', 'M', 'N', 'NG', 'P', 'R', 'S', 'SH', 'T',
  'TH', 'V', 'W', 'Y', 'Z', 'ZH', 'SIL',
] as const;
export type Phoneme = (typeof PHONEMES)[number];

export interface ScorePhoneme {
  p: Phoneme;
  dur_ms: number;
  stress: number; // 0 none, 1 primary, 2 secondary
  pitch_st: number; // pitch target relative to speaker baseline, semitones
}

/** Acoustic voice parameters the model derives from one speaker embedding. */
export interface VoiceParams {
  f0_hz: number; // baseline fundamental frequency
  pitch_range: number; // multiplier on prosodic pitch movements
  formant_scale: number; // vocal-tract-length scaling of formants
  breathiness: number; // 0..1 aspiration noise
  jitter: number; // 0..1 cycle-to-cycle pitch irregularity
  open_quotient: number; // 0.3 (pressed/tense) .. 0.8 (lax/soft)
  tempo: number; // speaking-rate multiplier (higher = faster)
  tilt: number; // 0 (dark) .. 1 (bright)
}

type Kind = 'vowel' | 'sonorant' | 'nasal' | 'fric' | 'vfric' | 'stop' | 'vstop' | 'affr' | 'aspirate' | 'sil';
interface PSpec {
  kind: Kind;
  f: [number, number, number];
  f2?: [number, number, number]; // diphthong end target
  noise?: number; // fricative / burst centre frequency
}

const S: Record<Phoneme, PSpec> = {
  AA: { kind: 'vowel', f: [730, 1090, 2440] }, AE: { kind: 'vowel', f: [660, 1720, 2410] },
  AH: { kind: 'vowel', f: [620, 1220, 2550] }, AO: { kind: 'vowel', f: [570, 840, 2410] },
  AW: { kind: 'vowel', f: [730, 1090, 2440], f2: [440, 1020, 2240] }, AY: { kind: 'vowel', f: [730, 1090, 2440], f2: [390, 1990, 2550] },
  EH: { kind: 'vowel', f: [530, 1840, 2480] }, ER: { kind: 'vowel', f: [490, 1350, 1690] },
  EY: { kind: 'vowel', f: [530, 1840, 2480], f2: [300, 2200, 2900] }, IH: { kind: 'vowel', f: [390, 1990, 2550] },
  IY: { kind: 'vowel', f: [270, 2290, 3010] }, OW: { kind: 'vowel', f: [570, 840, 2410], f2: [440, 1020, 2240] },
  OY: { kind: 'vowel', f: [570, 840, 2410], f2: [390, 1990, 2550] }, UH: { kind: 'vowel', f: [440, 1020, 2240] },
  UW: { kind: 'vowel', f: [300, 870, 2240] },
  L: { kind: 'sonorant', f: [360, 1100, 2700] }, R: { kind: 'sonorant', f: [420, 1300, 1600] },
  W: { kind: 'sonorant', f: [300, 700, 2200] }, Y: { kind: 'sonorant', f: [280, 2200, 2950] },
  M: { kind: 'nasal', f: [280, 1100, 2200] }, N: { kind: 'nasal', f: [280, 1500, 2600] }, NG: { kind: 'nasal', f: [280, 2000, 2700] },
  F: { kind: 'fric', f: [400, 1400, 2500], noise: 5000 }, TH: { kind: 'fric', f: [400, 1600, 2600], noise: 4500 },
  S: { kind: 'fric', f: [400, 1700, 2600], noise: 6500 }, SH: { kind: 'fric', f: [400, 1900, 2500], noise: 3200 },
  V: { kind: 'vfric', f: [300, 1400, 2500], noise: 4500 }, DH: { kind: 'vfric', f: [300, 1600, 2600], noise: 4000 },
  Z: { kind: 'vfric', f: [300, 1700, 2600], noise: 6000 }, ZH: { kind: 'vfric', f: [300, 1900, 2500], noise: 3000 },
  P: { kind: 'stop', f: [400, 1000, 2400], noise: 1000 }, T: { kind: 'stop', f: [400, 1700, 2600], noise: 4500 },
  K: { kind: 'stop', f: [400, 1900, 2500], noise: 2200 }, B: { kind: 'vstop', f: [300, 1000, 2400], noise: 900 },
  D: { kind: 'vstop', f: [300, 1700, 2600], noise: 4000 }, G: { kind: 'vstop', f: [300, 1900, 2500], noise: 2000 },
  CH: { kind: 'affr', f: [400, 1900, 2500], noise: 3200 }, JH: { kind: 'affr', f: [300, 1900, 2500], noise: 3000 },
  HH: { kind: 'aspirate', f: [500, 1500, 2500] }, SIL: { kind: 'sil', f: [500, 1500, 2500] },
};

class Resonator {
  private y1 = 0;
  private y2 = 0;
  run(x: number, f: number, bw: number): number {
    const T = 1 / SAMPLE_RATE;
    const c = -Math.exp(-2 * Math.PI * bw * T);
    const b = 2 * Math.exp(-Math.PI * bw * T) * Math.cos(2 * Math.PI * Math.min(f, SAMPLE_RATE * 0.45) * T);
    const a = 1 - b - c;
    const y = a * x + b * this.y1 + c * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function seededNoise(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

interface Frame {
  f: [number, number, number];
  voice: number; // voicing amplitude
  asp: number; // aspiration amplitude (through formants)
  fric: number; // frication amplitude (parallel band)
  fricF: number;
  f0: number;
}

/** Render a phoneme score with one voice to a mono Float32Array. */
export function renderSpeech(score: ScorePhoneme[], v: VoiceParams, seed = 1): Float32Array {
  const fs = v.formant_scale;
  const segs = score.map((s) => ({ ...s, dur: Math.max(20, s.dur_ms / Math.max(0.4, v.tempo)) }));
  const total = Math.ceil((segs.reduce((a, s) => a + s.dur, 0) / 1000 + 0.15) * SAMPLE_RATE);
  const frames: Frame[] = new Array(total);
  let n = 0;
  const totalMs = segs.reduce((a, s) => a + s.dur, 0);
  let tMs = 0;
  segs.forEach((seg, idx) => {
    const spec = S[seg.p] ?? S.SIL;
    const len = Math.round((seg.dur / 1000) * SAMPLE_RATE);
    const next = S[segs[idx + 1]?.p ?? 'SIL'];
    for (let i = 0; i < len && n < total; i++, n++) {
      const u = i / len;
      const ms = tMs + (u * seg.dur);
      let f: [number, number, number] = spec.f;
      if (spec.f2) f = [0, 1, 2].map((k) => spec.f[k] + (spec.f2![k] - spec.f[k]) * u) as [number, number, number];
      // coarticulation: glide towards next target in the last 30%
      if (u > 0.7 && next.kind !== 'sil') {
        const w = (u - 0.7) / 0.3 * 0.5;
        f = [0, 1, 2].map((k) => f[k] * (1 - w) + next.f[k] * w) as [number, number, number];
      }
      f = f.map((x) => x * fs) as [number, number, number];
      const declination = 1 - 0.12 * (ms / totalMs);
      const st = seg.pitch_st * v.pitch_range;
      const f0 = v.f0_hz * Math.pow(2, st / 12) * declination;
      let voice = 0, asp = 0, fric = 0;
      const env = Math.min(1, i / (0.012 * SAMPLE_RATE), (len - i) / (0.012 * SAMPLE_RATE));
      switch (spec.kind) {
        case 'vowel': voice = 1; break;
        case 'sonorant': voice = 0.7; break;
        case 'nasal': voice = 0.5; break;
        case 'fric': fric = 0.35; break;
        case 'vfric': voice = 0.4; fric = 0.2; break;
        case 'aspirate': asp = 0.5; break;
        case 'stop':
          if (u > 0.7) { fric = u < 0.8 ? 0.6 : 0.2; asp = u >= 0.8 ? 0.35 : 0; }
          break;
        case 'vstop':
          if (u < 0.7) voice = 0.12; else { fric = 0.35; voice = 0.5; }
          break;
        case 'affr':
          if (u > 0.35) fric = 0.4;
          if (seg.p === 'JH') voice = 0.3;
          break;
        case 'sil': break;
      }
      const stressGain = seg.stress === 1 ? 1.15 : seg.stress === 2 ? 1.05 : 0.9;
      frames[n] = { f, voice: voice * env * stressGain, asp: asp * env, fric: fric * env, fricF: (spec.noise ?? 3000) * Math.sqrt(fs), f0 };
    }
    tMs += seg.dur;
  });
  for (; n < total; n++) frames[n] = { f: [500, 1500, 2500], voice: 0, asp: 0, fric: 0, fricF: 3000, f0: v.f0_hz };

  // smooth parameter tracks (avoid clicks)
  const sm = { voice: 0, asp: 0, fric: 0, f0: frames[0]?.f0 ?? v.f0_hz, f: [...(frames[0]?.f ?? [500, 1500, 2500])] };
  const a = 0.995;
  const noise = seededNoise(seed);
  const out = new Float32Array(total);
  const r1 = new Resonator(), r2 = new Resonator(), r3 = new Resonator(), r4 = new Resonator(), r5 = new Resonator();
  const fr = new Resonator();
  const tiltR = new Resonator();
  let phase = 0;
  let periodJit = 1;
  let prevFlow = 0;
  const oq = Math.min(0.85, Math.max(0.25, v.open_quotient));
  for (let i = 0; i < total; i++) {
    const fr0 = frames[i];
    sm.voice = a * sm.voice + (1 - a) * fr0.voice;
    sm.asp = a * sm.asp + (1 - a) * fr0.asp;
    sm.fric = 0.98 * sm.fric + 0.02 * fr0.fric;
    sm.f0 = 0.999 * sm.f0 + 0.001 * fr0.f0;
    for (let k = 0; k < 3; k++) sm.f[k] = 0.996 * sm.f[k] + 0.004 * fr0.f[k];
    // glottal source (Rosenberg flow, differentiated)
    phase += (sm.f0 * periodJit) / SAMPLE_RATE;
    if (phase >= 1) {
      phase -= 1;
      periodJit = 1 + v.jitter * 0.06 * noise();
    }
    const tp = oq * 0.66, tn = oq * 0.34;
    let flow = 0;
    if (phase < tp) flow = 0.5 * (1 - Math.cos(Math.PI * phase / tp));
    else if (phase < tp + tn) flow = Math.cos(Math.PI * (phase - tp) / (2 * tn));
    const dflow = (flow - prevFlow) * 20;
    prevFlow = flow;
    const nz = noise();
    let src = dflow * sm.voice + nz * (sm.asp + v.breathiness * 0.25 * sm.voice * (0.5 + flow));
    // spectral tilt: blend a low-passed version for darker voices
    const lp = tiltR.run(src, 900, 1200);
    src = src * (0.35 + 0.65 * v.tilt) + lp * (1 - v.tilt) * 1.2;
    let y = r1.run(src, sm.f[0], 70);
    y = r2.run(y, sm.f[1], 90);
    y = r3.run(y, sm.f[2], 140);
    y = r4.run(y, 3500 * fs, 250);
    y = r5.run(y, 4500 * fs, 300);
    const fx = fr.run(nz * sm.fric, fr0.fricF, fr0.fricF * 0.35) * 2.5;
    out[i] = y + fx;
  }
  // DC removal + normalise
  let prev = 0, prevY = 0, peak = 1e-9;
  for (let i = 0; i < total; i++) {
    const y = out[i] - prev + 0.995 * prevY;
    prev = out[i];
    prevY = y;
    out[i] = y;
    peak = Math.max(peak, Math.abs(y));
  }
  for (let i = 0; i < total; i++) out[i] = (out[i] / peak) * 0.85;
  return out;
}
