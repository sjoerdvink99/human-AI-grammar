import test from 'node:test';
import assert from 'node:assert/strict';
import {
  iou, clampBox, audioFeatures, selectSoundingBoxes, composeFrameAnnotation, addKeyframeAnnotation,
  predictKeyframes, evaluateConsistency, selectNextKeyframe, expandKeyframes, trackToNextFrame,
  groundingExamples, fitGrounding, calibrate, DEFAULT_GROUNDING_PARAMETERS, groundingFeatures,
} from '../public/shared/tools.js';

const frames = Array.from({ length: 11 }, (_, i) => ({ index: i, time: i * 0.5 }));
const kf = (frame, x, sound = 'speech') => composeFrameAnnotation({ frame, time: frame * 0.5, box: { x, y: 0.1, w: 0.2, h: 0.2 }, sound, source: 'model' });

test('geometry', () => {
  assert.equal(iou({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 }), 1);
  assert.equal(clampBox({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }).w.toFixed(2), '0.10');
  assert.equal(clampBox({ x: 0.1, y: 0.1, w: 0, h: 0.2 }), null);
});

test('audio features: silence vs tone', () => {
  const sr = 16000;
  assert.equal(audioFeatures(new Float32Array(sr), sr).silent, true);
  const tone = Float32Array.from({ length: sr }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sr));
  const f = audioFeatures(tone, sr);
  assert.equal(f.silent, false);
  assert.ok(Math.abs(f.spectral_centroid_hz - 1000) < 150, String(f.spectral_centroid_hz));
});

test('select sounding boxes by threshold', () => {
  const s = selectSoundingBoxes([{ id: 1, score: 0.2 }, { id: 2, score: 0.9 }, { id: 3, score: 0.6 }], 0.5);
  assert.deepEqual(s.map((c) => c.id), [2, 3]);
});

test('compose validates sound class and box', () => {
  assert.throws(() => composeFrameAnnotation({ frame: 0, time: 0, box: null, sound: 'speech', source: 'manual' }));
  assert.throws(() => composeFrameAnnotation({ frame: 0, time: 0, box: { x: 0, y: 0, w: 0.1, h: 0.1 }, sound: 'meow', source: 'manual' }));
  assert.equal(composeFrameAnnotation({ frame: 0, time: 0, box: null, sound: 'none', source: 'manual' }).box, null);
});

test('process 3: consistent keyframes, expansion, next keyframe', () => {
  let kfs = [];
  for (const k of [kf(0, 0.1), kf(5, 0.35), kf(10, 0.6)]) kfs = addKeyframeAnnotation(kfs, k);
  const pred = predictKeyframes(kfs);
  assert.equal(pred.length, 1);
  const ev = evaluateConsistency(kfs, pred);
  assert.equal(ev.consistency, 'consistent');
  const fa = expandKeyframes(kfs, frames);
  assert.equal(fa.length, 11);
  assert.ok(Math.abs(fa[2].box.x - 0.2) < 1e-9);
  const next = selectNextKeyframe(kfs, 11, ev);
  assert.ok(next > 0 && next < 10 && next !== 5);
});

test('process 3: inconsistent keyframes flagged, gap with change preferred', () => {
  let kfs = [kf(0, 0.1), kf(4, 0.7, 'dog_bark'), kf(10, 0.1)];
  const ev = evaluateConsistency(kfs, predictKeyframes(kfs));
  assert.equal(ev.consistency, 'inconsistent');
  const next = selectNextKeyframe(kfs, 11, ev);
  assert.ok(next >= 1 && next <= 9);
});

test('expansion keeps human-confirmed frames and silences silent clips', () => {
  const kfs = [kf(0, 0.1), kf(10, 0.6)];
  const existing = []; existing[3] = { frame: 3, box: null, sound: 'none', source: 'edited' };
  const clips = frames.map((f) => ({ silent: f.index === 7 }));
  const fa = expandKeyframes(kfs, frames, clips, existing);
  assert.equal(fa[3].source, 'edited');
  assert.equal(fa[7].sound, 'none');
  assert.equal(fa[6].sound, 'speech');
});

test('process 4: tracking follows a moving square', () => {
  const gw = 40, gh = 30;
  const img = (ox) => { const a = new Uint8Array(gw * gh); for (let y = 10; y < 18; y++) for (let x = ox; x < ox + 8; x++) a[y * gw + x] = 255; return a; };
  const ann = { frame: 0, time: 0, box: { x: 10 / gw, y: 10 / gh, w: 8 / gw, h: 8 / gh }, sound: 'speech', source: 'model' };
  const next = trackToNextFrame(ann, img(10), img(13), gw, gh, 1, 0.5, { silent: false });
  assert.ok(Math.abs(next.box.x * gw - 13) < 0.01, String(next.box.x * gw));
  assert.equal(next.sound, 'speech');
  assert.equal(trackToNextFrame(ann, img(10), img(13), gw, gh, 1, 0.5, { silent: true }).sound, 'none');
});

test('process 7: training separates chosen from other candidates', () => {
  const audio = { loudness_db: -20 };
  const mk = (x, raw, chosen) => ({ box: { x, y: 0.2, w: 0.2, h: 0.2 }, features: groundingFeatures({ x, y: 0.2, w: 0.2, h: 0.2 }, raw, audio), chosen });
  const kfs = [];
  for (let i = 0; i < 6; i++) {
    const cands = [mk(0.1, 0.4, true), mk(0.6, 0.6, false)]; // model over-scores the wrong box: calibration must learn position
    kfs.push({ frame: i, box: cands[0].box, sound: 'speech', candidates: cands });
  }
  const ex = groundingExamples(kfs);
  assert.equal(ex.length, 12);
  const p = fitGrounding(ex, DEFAULT_GROUNDING_PARAMETERS);
  assert.equal(p.version, 1);
  assert.ok(calibrate(p, ex[0].x) > calibrate(p, ex[1].x));
  assert.throws(() => fitGrounding([], DEFAULT_GROUNDING_PARAMETERS));
});
