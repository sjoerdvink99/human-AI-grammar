// Deterministic "tool" steps of the design, shared by the browser and Node (tests, server).
// Every function is pure: inputs in, new values out.

export const OBJECT_TYPES = [
  'person', 'child', 'dog', 'cat', 'bird', 'horse', 'cow', 'sheep',
  'car', 'truck', 'motorcycle', 'bus', 'train', 'airplane', 'boat', 'bicycle',
  'guitar', 'piano', 'drum', 'violin', 'cello', 'trumpet', 'saxophone', 'flute', 'accordion', 'other_instrument',
  'phone', 'television', 'speaker', 'computer', 'clock', 'door', 'water', 'fire', 'tool', 'machine', 'other',
];

export const SOUND_CLASSES = [
  'speech', 'singing', 'laughter', 'crying', 'shouting', 'clapping', 'footsteps', 'whistling',
  'dog_bark', 'cat_meow', 'bird_song', 'animal_other',
  'engine', 'horn', 'siren', 'train', 'aircraft',
  'guitar', 'piano', 'drums', 'violin', 'cello', 'brass', 'woodwind', 'accordion', 'music_other',
  'ringtone', 'tv_or_radio', 'door', 'water', 'fire_crackle', 'tool_or_machine', 'impact',
  'other', 'none',
];

export const SOUND_THRESHOLD_DEFAULT = 0.5;
export const SILENCE_RMS = 0.008;

// ---------- geometry ----------
export function clampBox(b) {
  if (!b) return null;
  let x = Math.max(0, Math.min(1, Number(b.x))), y = Math.max(0, Math.min(1, Number(b.y)));
  let w = Math.max(0, Math.min(1 - x, Number(b.w))), h = Math.max(0, Math.min(1 - y, Number(b.h)));
  if (![x, y, w, h].every(Number.isFinite) || w < 0.005 || h < 0.005) return null;
  return { x, y, w, h };
}
export function iou(a, b) {
  if (!a || !b) return 0;
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const uni = a.w * a.h + b.w * b.h - inter;
  return uni > 0 ? inter / uni : 0;
}
const lerp = (a, b, t) => a + (b - a) * t;
export function lerpBox(a, b, t) {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) };
}

// ---------- audio ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k], ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/** Magnitude spectrogram: array of frames, each Float32Array(size/2) in dB. */
export function spectrogram(samples, size = 512, hop = 256) {
  const out = [];
  const win = new Float32Array(size).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
  for (let s = 0; s + size <= samples.length; s += hop) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = samples[s + i] * win[i];
    fft(re, im);
    const mag = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) mag[i] = 20 * Math.log10(Math.hypot(re[i], im[i]) + 1e-6);
    out.push(mag);
  }
  return out;
}

/** Numeric description of an audio clip (fed to the models as text, and to grounding features). */
export function audioFeatures(samples, sampleRate) {
  const n = samples.length || 1;
  let sum = 0, peak = 0, zc = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i]; sum += v * v; peak = Math.max(peak, Math.abs(v));
    if (i && (v >= 0) !== (samples[i - 1] >= 0)) zc++;
  }
  const rms = Math.sqrt(sum / n);
  const size = 1024, spec = spectrogram(samples, size, 512);
  const bands = { low: 0, mid: 0, high: 0 }; let num = 0, den = 0;
  for (const frame of spec) {
    for (let i = 1; i < frame.length; i++) {
      const p = Math.pow(10, frame[i] / 10), f = (i * sampleRate) / size;
      num += f * p; den += p;
      if (f < 300) bands.low += p; else if (f < 3000) bands.mid += p; else bands.high += p;
    }
  }
  const tot = bands.low + bands.mid + bands.high || 1;
  return {
    rms: round(rms, 4), peak: round(peak, 4),
    loudness_db: round(20 * Math.log10(rms + 1e-6), 1),
    zero_crossing_rate: round(zc / n, 4),
    spectral_centroid_hz: Math.round(den ? num / den : 0),
    band_low_lt300hz: round(bands.low / tot, 3), band_mid_300_3000hz: round(bands.mid / tot, 3), band_high_gt3000hz: round(bands.high / tot, 3),
    silent: rms < SILENCE_RMS,
  };
}
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// ---------- process 1: tool select (sounding boxes) ----------
export function selectSoundingBoxes(candidates, threshold = SOUND_THRESHOLD_DEFAULT) {
  return candidates.filter((c) => c.score >= threshold).sort((a, b) => b.score - a.score);
}

// ---------- annotation records ----------
export function composeFrameAnnotation({ frame, time, box, sound, object_type = null, source, candidates }) {
  if (!SOUND_CLASSES.includes(sound)) throw new Error('Unknown sound class: ' + sound);
  const rec = { frame, time: round(time, 3), box: sound === 'none' ? null : clampBox(box), sound, object_type, source };
  if (sound !== 'none' && !rec.box) throw new Error('A sounding annotation needs a box');
  if (candidates) rec.candidates = candidates;
  return rec;
}
/** tool compose: add/replace a keyframe annotation, keep sorted by frame. */
export function addKeyframeAnnotation(keyframes, ann) {
  return [...keyframes.filter((k) => k.frame !== ann.frame), ann].sort((a, b) => a.frame - b.frame);
}
/** tool compose: set one entry of frame_annotations (array indexed by frame). */
export function setFrameAnnotation(frameAnnotations, ann) {
  const next = frameAnnotations.slice();
  next[ann.frame] = ann;
  return next;
}

// ---------- process 3 ----------
function interpolateBetween(a, b, frame, time) {
  if (!a || !b) { const k = a || b; return { ...k, frame, time, source: 'interpolated', candidates: undefined }; }
  const t = (frame - a.frame) / (b.frame - a.frame || 1);
  if (a.sound === b.sound && a.box && b.box) {
    return { frame, time, box: lerpBox(a.box, b.box, t), sound: a.sound, object_type: a.object_type, source: 'interpolated' };
  }
  const k = t <= 0.5 ? a : b;
  return { frame, time, box: k.box, sound: k.sound, object_type: k.object_type, source: 'interpolated' };
}
function strip(a) { const { candidates, ...r } = a; return r; }

/** Annotation for any frame predicted from a sorted keyframe list. */
export function predictAt(keyframes, frame, time) {
  let prev = null, next = null;
  for (const k of keyframes) { if (k.frame <= frame) prev = k; else { next = k; break; } }
  if (prev && prev.frame === frame) return strip(prev);
  return strip(interpolateBetween(prev, next, frame, time));
}

/** tool expand: leave-one-out predictions at every keyframe that has neighbours on both sides. */
export function predictKeyframes(keyframes) {
  const out = [];
  for (let i = 1; i < keyframes.length - 1; i++) {
    const k = keyframes[i];
    const others = keyframes.filter((_, j) => j !== i);
    out.push({ ...predictAt(others, k.frame, k.time), source: 'predicted' });
  }
  return out;
}

/** tool evaluate: compare predictions with the actual keyframes. */
export function evaluateConsistency(keyframes, predicted) {
  const issues = [];
  for (const p of predicted) {
    const k = keyframes.find((x) => x.frame === p.frame);
    const overlap = k.box && p.box ? iou(k.box, p.box) : (k.box || p.box ? 0 : 1);
    const ok = k.sound === p.sound && overlap >= 0.5;
    if (!ok) issues.push({ frame: k.frame, expected_sound: p.sound, actual_sound: k.sound, iou: round(overlap, 2) });
  }
  // neighbouring keyframes whose sound differs also mark a change point that needs a closer look
  return { consistency: issues.length ? 'inconsistent' : 'consistent', issues };
}

/** tool select: frame index of the next keyframe to annotate, or null when every gap is closed. */
export function selectNextKeyframe(keyframes, nFrames, evaluation) {
  if (!nFrames) return null;
  if (!keyframes.length) return Math.floor(nFrames / 2);
  const bad = new Set((evaluation?.issues || []).map((i) => i.frame));
  const gaps = [];
  const pts = [{ frame: -1, edge: true }, ...keyframes, { frame: nFrames, edge: true }];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = b.frame - a.frame - 1;
    if (len < 1) continue;
    let weight = len;
    if (!a.edge && !b.edge) {
      const differ = a.sound !== b.sound || (a.box && b.box ? iou(a.box, b.box) < 0.3 : !!a.box !== !!b.box);
      if (differ) weight *= 2;
    }
    if (bad.has(a.frame) || bad.has(b.frame)) weight *= 1.5;
    const mid = a.edge ? Math.floor((b.frame) / 2) : b.edge ? Math.ceil((a.frame + nFrames - 1) / 2) : Math.round((a.frame + b.frame) / 2);
    gaps.push({ weight, mid, len });
  }
  if (!gaps.length) return null;
  gaps.sort((x, y) => y.weight - x.weight);
  return gaps[0].mid;
}

/**
 * tool expand: keyframes -> annotation for every frame. Frames whose audio clip is silent get
 * sound "none". Frames already confirmed or edited by a human are kept.
 */
export function expandKeyframes(keyframes, frames, clipFeatures = [], existing = []) {
  const out = new Array(frames.length).fill(null);
  if (!keyframes.length) return existing.slice();
  for (let i = 0; i < frames.length; i++) {
    const keep = existing[i];
    if (keep && (keep.source === 'edited' || keep.source === 'confirmed')) { out[i] = keep; continue; }
    const kf = keyframes.find((k) => k.frame === i);
    if (kf) { out[i] = strip(kf); continue; }
    let p = predictAt(keyframes, i, frames[i].time);
    if (clipFeatures[i]?.silent) p = { ...p, box: null, sound: 'none', object_type: null };
    out[i] = p;
  }
  return out;
}

// ---------- process 4: tool expand (track to next frame) ----------
/**
 * Block matching on small grayscale frames. gray arrays are Uint8Array(gw*gh).
 * Returns the annotation for frame+1 with the box shifted to the best match.
 */
export function trackToNextFrame(ann, prevGray, nextGray, gw, gh, nextFrame, nextTime, nextClip) {
  if (nextClip?.silent) return { frame: nextFrame, time: nextTime, box: null, sound: 'none', object_type: null, source: 'tracked' };
  if (!ann.box) return { ...strip(ann), frame: nextFrame, time: nextTime, source: 'tracked' };
  const bx = Math.round(ann.box.x * gw), by = Math.round(ann.box.y * gh);
  const bw = Math.max(2, Math.round(ann.box.w * gw)), bh = Math.max(2, Math.round(ann.box.h * gh));
  const step = Math.max(1, Math.floor(Math.max(bw, bh) / 24));
  const R = Math.max(4, Math.round(Math.max(bw, bh) * 0.35));
  let best = { dx: 0, dy: 0, cost: Infinity };
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      let cost = 0, cnt = 0;
      for (let y = 0; y < bh; y += step) {
        const sy = by + y, ty = sy + dy;
        if (sy < 0 || sy >= gh || ty < 0 || ty >= gh) continue;
        for (let x = 0; x < bw; x += step) {
          const sx = bx + x, tx = sx + dx;
          if (sx < 0 || sx >= gw || tx < 0 || tx >= gw) continue;
          cost += Math.abs(prevGray[sy * gw + sx] - nextGray[ty * gw + tx]); cnt++;
        }
      }
      if (!cnt) continue;
      cost = cost / cnt + 0.05 * Math.hypot(dx, dy); // small prior towards no motion
      if (cost < best.cost) best = { dx, dy, cost };
    }
  }
  const box = clampBox({ x: ann.box.x + best.dx / gw, y: ann.box.y + best.dy / gh, w: ann.box.w, h: ann.box.h }) || ann.box;
  return { frame: nextFrame, time: nextTime, box, sound: ann.sound, object_type: ann.object_type, source: 'tracked', match_cost: round(best.cost, 2) };
}

// ---------- model_3 grounding calibration (shared by server evaluate + train) ----------
export const DEFAULT_GROUNDING_PARAMETERS = {
  features: ['logit_model_score', 'box_area', 'centeredness', 'loudness'],
  weights: [1, 0, 0, 0], bias: 0, trained_on: 0, positives: 0, accuracy: null, version: 0,
};
export function groundingFeatures(box, rawScore, audio) {
  const r = Math.min(0.99, Math.max(0.01, rawScore));
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const loud = audio ? Math.max(0, Math.min(1, ((audio.loudness_db ?? -60) + 60) / 60)) : 0.5;
  return [Math.log(r / (1 - r)), box.w * box.h, 1 - Math.min(1, Math.hypot(cx - 0.5, cy - 0.5) / 0.7071), loud];
}
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
export function calibrate(params, feats) {
  let z = params.bias;
  for (let i = 0; i < feats.length; i++) z += (params.weights[i] || 0) * feats[i];
  return sigmoid(z);
}
/** Logistic regression (L2, gradient descent) over keyframe candidates. */
export function fitGrounding(examples, prev = DEFAULT_GROUNDING_PARAMETERS, { epochs = 800, lr = 0.3, l2 = 0.01 } = {}) {
  const pos = examples.filter((e) => e.y === 1).length;
  if (!examples.length || pos === 0 || pos === examples.length) {
    throw new Error('Training needs keyframes with at least one chosen and one non-chosen candidate box');
  }
  const d = examples[0].x.length;
  let w = prev.weights.slice(0, d), b = prev.bias;
  while (w.length < d) w.push(0);
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Array(d).fill(0); let gb = 0;
    for (const e of examples) {
      const p = calibrate({ weights: w, bias: b }, e.x), err = p - e.y;
      for (let i = 0; i < d; i++) gw[i] += err * e.x[i];
      gb += err;
    }
    for (let i = 0; i < d; i++) w[i] -= lr * (gw[i] / examples.length + l2 * w[i]);
    b -= lr * (gb / examples.length);
  }
  const acc = examples.filter((e) => (calibrate({ weights: w, bias: b }, e.x) >= 0.5) === (e.y === 1)).length / examples.length;
  return { ...prev, weights: w.map((v) => round(v, 4)), bias: round(b, 4), trained_on: examples.length, positives: pos, accuracy: round(acc, 3), version: (prev.version || 0) + 1, trained_at: new Date().toISOString() };
}
/** Training examples from keyframe annotations: chosen box (IoU ≥ 0.5) = 1, other candidates = 0. */
export function groundingExamples(keyframeAnnotations) {
  const ex = [];
  for (const k of keyframeAnnotations) {
    for (const c of k.candidates || []) {
      if (!Array.isArray(c.features)) continue;
      ex.push({ x: c.features, y: k.box && iou(c.box, k.box) >= 0.5 ? 1 : 0 });
    }
  }
  return ex;
}
