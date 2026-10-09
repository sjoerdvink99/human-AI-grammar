// @ts-check
// tool_2 translate — MIDI preview and visualization.
// symbolic_sketch → sketch_audio (WAV) + sketch_visual (piano-roll SVG), plus a downloadable .mid of the sketch.
import { randomUUID } from 'node:crypto';
import { saveMedia } from './storage.js';
import { pianoRollSvg, renderWav, writeMidi } from './synth.js';

/**
 * @param {import('./tool1-refine.js').Score} sketch
 * @returns {Promise<{ sketchAudio: { url: string, seconds: number }, sketchVisual: { svg: string }, midiUrl: string }>}
 */
export async function renderPreview(sketch) {
  const id = `sketch-${randomUUID().slice(0, 8)}`;
  const wav = renderWav(sketch);
  const audioUrl = await saveMedia(`${id}.wav`, wav);
  const midiUrl = await saveMedia(`${id}.mid`, writeMidi(sketch));
  const seconds = Math.round((sketch.bars * sketch.beatsPerBar * 60) / sketch.tempo * 10) / 10;
  return { sketchAudio: { url: audioUrl, seconds }, sketchVisual: { svg: pianoRollSvg(sketch) }, midiUrl };
}
