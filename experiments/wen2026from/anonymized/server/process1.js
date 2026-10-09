// Process 1 model steps. One prompt per operation, built only from the representations in the preceding state.
import fs from 'node:fs/promises';
import path from 'node:path';
import { callModel, callValidated, extractJson } from './llm.js';
import { INSTRUMENTS, validateBrief, validateMusicBrief, validateInstrument, validateScore, beatsPerBar } from './schemas.js';
import { renderScore } from './audio.js';
import { runDir } from './tools.js';

// Distinct model roles, each with its own configuration.
const SYSTEM = {
  model_1: 'You are a warm creative collaborator helping someone plan a short illustrated musical scene. You ask focused follow-up questions and then write a precise scene brief. Reply only in the format requested.',
  model_2: 'You are an art director. You turn scene briefs into vivid, concrete picture descriptions for an illustrator working in flat vector shapes. Reply only with the description.',
  model_3: 'You are a film composer. You turn scene briefs and picture descriptions into precise music briefs. Reply only with JSON.',
  model_4: `You are an orchestration classifier. Given a scene, you choose the single best instrument from a fixed list: ${INSTRUMENTS.join(', ')}. Reply with the instrument name only.`,
  model_5: 'You are a vector illustrator. You draw scenes as clean, self-contained SVG using only basic shapes, paths and gradients. Reply only with the SVG code.',
  model_6: 'You are a melodist and arranger. You write short pieces as note lists in a strict JSON format. Reply only with JSON.',
};

const qaText = qa => qa.map((x, i) => `Q${i + 1}: ${x.q}\nA${i + 1}: ${x.a}`).join('\n');

/** P1.1 / P1.3 / P1.5 [model_1 generate]~ : r1 (+ r3 | r5 answers so far) → r2 | r4 | r6 */
export async function askQuestion({ r1, qa = [] }) {
  const n = qa.length + 1;
  const focus = ['who or what is in the scene and where it takes place', 'the feeling, time of day and colours', 'what the music should feel like (pace, energy, any sound they imagine)'][n - 1] || 'anything still unclear';
  const prompt = `The person's idea for a scene:\n"""${r1}"""\n${qa.length ? `\nWhat they have told you so far:\n${qaText(qa)}\n` : ''}
Ask follow-up question ${n} of 3. Focus on ${focus}. Do not repeat anything already answered.
Ask exactly one short question (max 25 words), in plain friendly language. Output only the question.`;
  return callValidated({ role: 'model_1', system: SYSTEM.model_1, prompt }, t => {
    const q = t.trim().replace(/^["']|["']$/g, '');
    if (!q || q.length > 300) throw new Error('expected one short question');
    return q;
  });
}

/** P1.7 [model_1 compose]~ : r1 + r3 + r5 + r7 → r8 scene brief */
export async function composeBrief({ r1, qa }) {
  const prompt = `Idea: """${r1}"""\n\nConversation:\n${qaText(qa)}\n
Compose a scene brief as JSON with exactly these fields:
{"title": string (max 6 words), "setting": string, "characters": [string] (0-5 short descriptions), "mood": string (1-3 words), "time_of_day": string, "palette": ["#rrggbb", ...] (3-5 colours), "story": string (2-4 sentences of what happens in the moment shown)}
Stay faithful to everything the person said. Output only the JSON.`;
  return callValidated({ role: 'model_1', system: SYSTEM.model_1, prompt }, t => validateBrief(extractJson(t)));
}

/** P1.8 [model_2 expand]~ : r8 → r9 picture prompt */
export async function expandPicturePrompt({ r8 }) {
  const prompt = `Scene brief:\n${JSON.stringify(r8, null, 2)}\n
Write one paragraph (80-150 words) describing a single landscape-format illustration of this scene: composition (foreground, middle, background), shapes, positions, lighting and which palette colours go where. Concrete and drawable with simple vector shapes. Output only the paragraph.`;
  return callValidated({ role: 'model_2', system: SYSTEM.model_2, prompt }, t => {
    const s = t.trim();
    if (s.split(/\s+/).length < 30) throw new Error('description too short');
    return s.slice(0, 2000);
  });
}

/** P1.9 [model_3 expand]~ : r8 + r9 → r10 music brief */
export async function expandMusicBrief({ r8, r9 }) {
  const prompt = `Scene brief:\n${JSON.stringify(r8, null, 2)}\n\nPicture:\n${r9}\n
Write a music brief for a short theme for this scene as JSON:
{"tempo_bpm": number 50-180, "key": one of C C# Db D D# Eb E F F# Gb G G# Ab A A# Bb B, "mode": "major"|"minor", "time_signature": "4/4"|"3/4"|"6/8", "bars": integer 4-16, "mood": string, "dynamics": string, "style_notes": string (1-2 sentences on melody shape and rhythm)}
Output only the JSON.`;
  return callValidated({ role: 'model_3', system: SYSTEM.model_3, prompt }, t => validateMusicBrief(extractJson(t)));
}

/** P1.10 [model_4 select] : r8 + r9 + r10 → r11 instrument (fixed set) */
export async function selectInstrument({ r8, r9, r10 }) {
  const prompt = `Scene brief:\n${JSON.stringify(r8)}\n\nPicture:\n${r9}\n\nMusic brief:\n${JSON.stringify(r10)}\n
Which one instrument fits best? Options: ${INSTRUMENTS.join(', ')}. Answer with one word from the options.`;
  return callValidated({ role: 'model_4', system: SYSTEM.model_4, prompt }, validateInstrument, 3);
}

function validateSvg(text) {
  const s = text.indexOf('<svg'), e = text.lastIndexOf('</svg>');
  if (s < 0 || e < 0) throw new Error('no <svg> element');
  let svg = text.slice(s, e + 6);
  if (/<script|on\w+\s*=|<foreignObject/i.test(svg)) throw new Error('SVG must not contain scripts, event handlers or foreignObject');
  if (/(?:href|src)\s*=\s*["'](?:https?:|data:|file:)/i.test(svg)) throw new Error('SVG must not reference external resources');
  if (!/viewBox/.test(svg)) throw new Error('SVG needs a viewBox');
  if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}

/** P1.11 [model_5 generate]~ : r9 + r10 + r11 → r12 SVG illustration */
export async function generatePicture({ r9, r10, r11 }) {
  const prompt = `Draw this illustration:\n${r9}\n\nThe scene's music is ${r10.mood}, ${r10.mode}, ${r10.tempo_bpm} bpm, played on ${r11}; let that feeling show in the shapes and light.\n
Requirements: one <svg> element with xmlns and viewBox="0 0 800 600"; fill the whole canvas with a background; 20-80 elements; basic shapes, paths, linear/radial gradients only; no text, no scripts, no external images or fonts. Output only the SVG.`;
  return callValidated({ role: 'model_5', system: SYSTEM.model_5, prompt }, validateSvg);
}

/** P1.13 [model_6 generate]~ : r13 + r10 + r11 → r14 audio (model writes a score, rendered with the r11 timbre) */
export async function generateMusic({ runId, r10, r11 }) {
  const dir = runDir(runId);
  const totalBeats = r10.bars * beatsPerBar(r10.time_signature);
  const prompt = `Look at the illustration in the file r13.png in the current directory (use the Read tool) and compose its theme.\n
Music brief: ${JSON.stringify(r10)}\nInstrument: ${r11}\n
Write ${r10.bars} bars (${totalBeats} beats in total, counting in quarter-note beats${r10.time_signature === '6/8' ? '; 6/8 counts as 3 beats per bar' : ''}) as JSON:
{"melody": [{"note": "E4", "beats": 1}, ...], "bass": [{"note": "C3", "beats": 4}, ...]}
- note is a pitch name with octave (C4 = middle C, sharps "#", flats "b") or "rest"
- melody range G3..E6, bass range A1..C4; beats may be 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4
- each voice must add up to exactly ${totalBeats} beats; stay in ${r10.key} ${r10.mode}; end on the tonic
Output only the JSON.`;
  const score = await callValidated({ role: 'model_6', system: SYSTEM.model_6, prompt, imageDir: dir }, t => validateScore(extractJson(t), totalBeats));
  const pcm = renderScore(score, r11, r10.tempo_bpm);
  await fs.writeFile(path.join(dir, 'r14.f32'), Buffer.from(pcm.buffer));
  return { score, samples: pcm.length };
}

export { callModel };
