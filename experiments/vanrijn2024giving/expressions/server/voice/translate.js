// Process 1, [tool_1 translate]: voice_configs -> speaker_embeddings.
// Deterministic mapping of slider parameters to an 8-dimensional acoustic speaker embedding.
import { normaliseParams } from './params.js';

export const EMBEDDING_LEGEND = [
  'f0_mean: mean fundamental frequency, -1 = ~70 Hz (very low) .. +1 = ~330 Hz (very high), 0 = ~155 Hz',
  'f0_range: intonation range, -1 = flat monotone .. +1 = very wide, sing-song',
  'tempo: speaking rate, -1 = ~105 wpm .. +1 = ~290 wpm, 0 = ~175 wpm',
  'vocal_tract: perceived speaker size, -1 = tiny/child-like .. +1 = huge/adult-large',
  'tilt: spectral tilt, -1 = dark/muffled .. +1 = bright/thin',
  'synthetic: degree of synthetic/robotic quality, -1 = fully natural .. +1 = strongly mechanical',
  'arousal: overall activation (derived from tempo, f0 and range)',
  'expressivity: emotional expressiveness, high when range is wide and quality is natural',
];

const r3 = (x) => Math.round(x * 1000) / 1000;

export function toEmbedding(params) {
  const p = normaliseParams(params);
  const f0 = Math.tanh(1.1 * p.pitch - 0.35 * p.size);
  const arousal = Math.tanh(0.5 * p.rate + 0.3 * p.pitch + 0.4 * p.pitch_range);
  const expressivity = Math.tanh(0.8 * p.pitch_range - 0.6 * p.robotness);
  return [f0, p.pitch_range, p.rate, p.size, p.brightness, p.robotness, arousal, expressivity].map(r3);
}

/** Real-unit targets implied by the params (used by the renderer and the DSP stage). */
export function acousticTargets(params) {
  const p = normaliseParams(params);
  return {
    f0_hz: 155 * Math.pow(2, 1.1 * p.pitch - 0.35 * p.size),
    rate_wpm: 175 * Math.pow(2, 0.73 * p.rate),
    resample: Math.pow(2, -0.22 * p.size), // >1 = smaller voice (formants up)
    tilt: p.brightness,
    robot: (p.robotness + 1) / 2,
  };
}
