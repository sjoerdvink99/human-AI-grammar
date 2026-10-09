// [tool_1 translate], [tool_1 compose], [tool_2 generate] — deterministic code.
import fs from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { SR, encodeWav, decodeWav, normalize, fade, trackPitch, segmentNotes, addNote, midiToHz } from './audio.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data/runs');
export const runDir = id => {
  if (!/^[a-z0-9-]{8,64}$/i.test(id)) throw new Error('bad run id');
  return path.join(DATA_DIR, id);
};

/** P1.12 [tool_1 translate]: r12 SVG → r13 PNG (800×600). */
export async function rasterize(runId, svg) {
  const dir = runDir(runId);
  await fs.mkdir(dir, { recursive: true });
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 800 }, background: '#ffffff' }).render().asPng();
  await fs.writeFile(path.join(dir, 'r13.png'), png);
  return { r13: `/files/${runId}/r13.png`, bytes: png.length };
}

/** P1.14 [tool_1 translate]: r14 float PCM → r15 normalised, faded 16-bit WAV. */
export async function encodeAudio(runId) {
  const dir = runDir(runId);
  const raw = await fs.readFile(path.join(dir, 'r14.f32'));
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const wav = encodeWav(fade(normalize(pcm)));
  await fs.writeFile(path.join(dir, 'r15.wav'), wav);
  return { r15: `/files/${runId}/r15.wav`, seconds: +(pcm.length / SR).toFixed(1) };
}

/** P1.15 [tool_1 compose]: r13 + r15 + r11 → r16 scene card (manifest + self-contained HTML). */
export async function composeCard(runId, { r11, title }) {
  const dir = runDir(runId);
  const png = await fs.readFile(path.join(dir, 'r13.png'));
  const wav = await fs.readFile(path.join(dir, 'r15.wav'));
  const card = { id: runId, title: title || 'Scene', image: `/files/${runId}/r13.png`, audio: `/files/${runId}/r15.wav`, instrument: r11, created: new Date().toISOString() };
  await fs.writeFile(path.join(dir, 'r16.json'), JSON.stringify(card, null, 2));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(card.title)}</title>
<body style="font-family:system-ui;max-width:820px;margin:2rem auto;text-align:center;background:#faf7f2">
<h1>${esc(card.title)}</h1><img style="max-width:100%;border-radius:12px" src="data:image/png;base64,${png.toString('base64')}">
<p>Played on <b>${esc(r11)}</b></p><audio controls src="data:audio/wav;base64,${wav.toString('base64')}"></audio></body>`;
  await fs.writeFile(path.join(dir, 'r16.html'), html);
  return { r16: { ...card, html: `/files/${runId}/r16.html` } };
}

/** P2.1 [tool_2 generate]: r16 + r17 (recorded voice WAV) → r18 duet WAV. */
export async function duet(runId, wavBuffer, take) {
  const dir = runDir(runId);
  const card = JSON.parse(await fs.readFile(path.join(dir, 'r16.json'), 'utf8'));
  const backing = decodeWav(await fs.readFile(path.join(dir, 'r15.wav')));
  const voice = decodeWav(wavBuffer);
  if (voice.length < SR * 0.3) throw new Error('recording is too short');
  await fs.writeFile(path.join(dir, `r17_${take}.wav`), encodeWav(voice));
  const notes = segmentNotes(trackPitch(voice));
  const len = Math.max(backing.length, voice.length + SR);
  const lead = new Float32Array(len);
  for (const n of notes) addNote(lead, card.instrument, midiToHz(n.midi), n.start, n.dur, 0.35);
  const mix = new Float32Array(len);
  for (let i = 0; i < len; i++) mix[i] = 0.55 * (backing[i] || 0) + lead[i];
  await fs.writeFile(path.join(dir, `r18_${take}.wav`), encodeWav(fade(normalize(mix))));
  return { r18: `/files/${runId}/r18_${take}.wav`, r17: `/files/${runId}/r17_${take}.wav`, notes: notes.length, take };
}
