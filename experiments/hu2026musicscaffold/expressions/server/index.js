// HTTP API: one endpoint per transformation of the design.
import express from 'express';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPatterns } from './patterns.js';
import { applyRules, parseMsk } from './msk.js';
import { validateAttributes, validateRules } from './schemas.js';
import { renderWav } from './synth.js';
import { decodeWav } from './synth.js';
import { renderPianoRoll } from './pianoroll.js';
import { evaluateAlignment } from './evaluate.js';
import { listLibrary, composeEntry, AUDIO_DIR } from './library.js';
import { expandIntent, generateGuidance, matchPattern, generateRules, generateMusic } from './pipeline.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(join(ROOT, 'public')));
app.use('/audio', express.static(AUDIO_DIR));

const route = (fn) => async (req, res) => {
  try { res.json(await fn(req.body || {})); } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
};

app.get('/api/patterns', (_req, res) => res.json(loadPatterns().map(({ id, meta, tracks, source }) => ({ id, meta, tracks, source }))));
app.get('/api/library', (_req, res) => res.json(listLibrary()));

// P1 [model_1 expand]~
app.post('/api/expand', route(({ intent }) => expandIntent(intent)));
// P2/P3 [model_1 generate]~ guidance
// Process 2 passes previous_guidance (guidance_1 is in its state);
// process 3 passes use_library (music_library* is in its state instead).
app.post('/api/guidance', route(({ attributes, previous_guidance: previousGuidance, use_library: useLibrary }) =>
  generateGuidance(attributes, { previousGuidance, library: useLibrary ? listLibrary() : null })));
// [model_2 match]
app.post('/api/match', route(({ attributes, guidance }) => matchPattern(attributes, guidance)));
// [model_1 generate]~ refinement rules
app.post('/api/rules', route(({ attributes, guidance, matched_pattern: mp }) => generateRules(attributes, guidance, mp)));
// [tool_1 modify]
app.post('/api/apply', route(({ matched_pattern: mp, refinement_rules: rules }) => {
  const p = loadPatterns().find((x) => x.id === mp?.id);
  if (!p) throw new Error('unknown matched_pattern');
  const names = parseMsk(p.source).tracks.map((t) => t.name);
  return { symbolic_sketch: applyRules(p.source, validateRules(rules, names)) };
}));
// [tool_2 translate]
app.post('/api/render', route(({ symbolic_sketch: src }) => ({
  sketch_audio: `data:audio/wav;base64,${renderWav(src).toString('base64')}`,
  sketch_visual: renderPianoRoll(src),
})));
// P3 [model_3 generate]~
app.post('/api/compose', route(async ({ attributes, symbolic_sketch: s, confirmation }) => {
  const music = await generateMusic(attributes, s, confirmation);
  return { music, music_visual: renderPianoRoll(music.msk) };
}));
// P3 [tool_3 evaluate]
app.post('/api/evaluate', route(({ attributes, music }) => {
  const id = String(music?.id || '').replace(/[^a-z0-9-]/gi, '');
  const { samples } = decodeWav(readFileSync(join(AUDIO_DIR, `${id}.wav`)));
  return evaluateAlignment(validateAttributes(attributes), music.msk, samples);
}));
// P3 [tool_4 compose]
app.post('/api/library', route((body) => ({ entry: composeEntry(body), library: listLibrary() })));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
