import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, save, newId, ROOT, AUDIO_DIR, IMAGE_DIR, DEFAULT_LITERATURE_LABELS } from './store.js';
import { ensureDefaultRobots } from './robots.js';
import { VOICE_DIMENSIONS, SLIDER_POSITIONS, neutralParams, dimensionForRound } from './voice/params.js';
import { toEmbedding } from './voice/translate.js';
import { synthesizeSpeech, getAvailableVoices } from './voice/synthesize.js';
import { applyVoiceModification } from './voice/dsp.js';
import { composeSliderChoice, revertConfig } from './compose.js';
import { mergeTags, tagSummary } from './tags.js';
import { aggregateRatings, validateRatingRow, toCsv } from './ratings.js';
import { extractFactors, matchByVisual, matchByProfile } from './analysis.js';

const db = getDb();
if (ensureDefaultRobots(db)) save();

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/images', express.static(IMAGE_DIR));
app.use('/audio', express.static(AUDIO_DIR));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));
const findConfig = (id) => {
  const c = db.voice_configs.find((x) => x.id === id);
  if (!c) throw new Error('unknown voice config');
  return c;
};
const kindOk = (k) => { if (k !== 'image' && k !== 'voice') throw new Error('kind must be image or voice'); return k; };

/** voices_1: one entry per voice config that has a voice. */
const voiceItems = () => db.voice_configs.filter((c) => c.voice).map((c) => ({
  id: c.id, robot_id: c.robot_id, audio: c.voice.audio, sentence: c.voice.sentence, params: c.params, round: c.round,
}));
const itemIds = (kind) => (kind === 'image' ? db.robot_images.map((r) => r.id) : voiceItems().map((v) => v.id));

// ---------- shared state ----------
app.get('/api/state', wrap(async (_req, res) => {
  res.json({
    robot_images: db.robot_images,
    sentences: db.sentences,
    voice_configs: db.voice_configs,
    voices: voiceItems(),
    dimensions: VOICE_DIMENSIONS,
    slider_positions: SLIDER_POSITIONS,
    literature_labels: db.literature_labels,
    attributes: db.attributes,
    has_features: Object.keys(db.image_features),
  });
}));

app.put('/api/sentences', wrap((req, res) => {
  const s = (req.body.sentences || []).map((x) => String(x).trim()).filter((x) => x && x.length <= 200);
  if (!s.length) throw new Error('at least one sentence is required');
  db.sentences = s; save(); res.json(db.sentences);
}));

app.post('/api/robot-images', wrap((req, res) => {
  const m = String(req.body.dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,(.+)$/);
  if (!m) throw new Error('expected an image data URL');
  const ext = m[1] === 'svg+xml' ? 'svg' : m[1] === 'jpeg' ? 'jpg' : m[1];
  const id = newId('robot');
  const file = `${id}.${ext}`;
  fs.writeFileSync(path.join(IMAGE_DIR, file), Buffer.from(m[2], 'base64'));
  const robot = { id, name: String(req.body.name || 'Robot').slice(0, 40), file };
  db.robot_images.push(robot); save(); res.json(robot);
}));

// image features used by tool_3 match (computed in the browser from the rendered image)
app.post('/api/robot-images/:id/features', wrap((req, res) => {
  const f = req.body.features;
  if (!Array.isArray(f) || f.length < 8 || f.some((v) => !Number.isFinite(v))) throw new Error('invalid features');
  db.image_features[req.params.id] = f; save(); res.json({ ok: true });
}));

// ---------- process 1: voice creation loop ----------
app.post('/api/voice-configs', wrap((req, res) => {
  const robot = db.robot_images.find((r) => r.id === req.body.robot_id);
  if (!robot) throw new Error('unknown robot');
  const config = { id: newId('vc'), robot_id: robot.id, params: neutralParams(), round: 0, history: [], voice: null, created_at: new Date().toISOString() };
  db.voice_configs.push(config); save(); res.json(config);
}));

const inflight = new Map();
async function generateRound(config) {
  const round = config.round;
  const dimension = dimensionForRound(round);
  const sentence = db.sentences[round % db.sentences.length];
  const candidates = SLIDER_POSITIONS.map((value) => ({ value, params: { ...config.params, [dimension]: value } }));
  // [tool_1 translate] voice_configs -> speaker_embeddings
  candidates.forEach((c) => (c.embedding = toEmbedding(c.params)));
  // [model translate]~ speaker_embeddings + sentences -> speech
  const speech = await synthesizeSpeech(candidates.map((c) => c.embedding), sentence);
  // [tool_1 modify] speech -> voices
  candidates.forEach((c, i) => {
    c.plan = speech[i].plan;
    c.audio = applyVoiceModification(speech[i].file, c.params);
    c.sentence = sentence;
  });
  return { config_id: config.id, round, dimension, sentence, candidates, generated_at: new Date().toISOString() };
}

app.get('/api/voice-configs/:id/round', wrap((req, res) => {
  const c = findConfig(req.params.id);
  const r = db.slider_rounds[c.id];
  res.json(r && r.round === c.round ? r : null);
}));

app.post('/api/voice-configs/:id/round', wrap(async (req, res) => {
  const c = findConfig(req.params.id);
  const existing = db.slider_rounds[c.id];
  if (existing && existing.round === c.round && !req.query.regenerate) return res.json(existing);
  const key = `${c.id}:${c.round}`;
  if (!inflight.has(key)) inflight.set(key, generateRound(c).finally(() => inflight.delete(key)));
  const round = await inflight.get(key);
  db.slider_rounds[c.id] = round; save(); res.json(round);
}));

app.post('/api/voice-configs/:id/choose', wrap((req, res) => {
  const c = findConfig(req.params.id);
  const round = db.slider_rounds[c.id];
  if (!round || round.round !== c.round) throw new Error('no slider round generated for the current round');
  const cand = round.candidates.find((x) => Math.abs(x.value - Number(req.body.value)) < 1e-6);
  if (!cand) throw new Error('value is not one of the slider positions');
  const choice = {
    id: newId('choice'), robot_id: c.robot_id, config_id: c.id, dimension: round.dimension, value: cand.value,
    round: c.round, participant: String(req.body.participant || 'anonymous'), at: new Date().toISOString(),
  };
  db.slider_choices.push(choice);
  composeSliderChoice(c, choice, cand);
  delete db.slider_rounds[c.id];
  save(); res.json({ config: c, choice });
}));

app.post('/api/voice-configs/:id/revert', wrap((req, res) => {
  const c = revertConfig(findConfig(req.params.id), Number(req.body.round));
  delete db.slider_rounds[c.id]; save(); res.json(c);
}));

// ---------- processes 2 & 3: open-ended tagging loop ----------
app.get('/api/tags/:kind/summary', wrap((req, res) => res.json(tagSummary(db.tags, kindOk(req.params.kind)))));
app.get('/api/tags/:kind/:item', wrap((req, res) => {
  const kind = kindOk(req.params.kind);
  res.json(db.tags.filter((t) => t.kind === kind && t.item_id === req.params.item));
}));
app.post('/api/tags/:kind/:item', wrap((req, res) => {
  const kind = kindOk(req.params.kind);
  if (!itemIds(kind).includes(req.params.item)) throw new Error('unknown item');
  const participant = String(req.body.participant || '').trim();
  if (!participant) throw new Error('participant ID required');
  const { tags, feedback } = mergeTags(db.tags, {
    kind, item_id: req.params.item, participant, new_tags: req.body.new_tags, feedback: req.body.feedback,
  }, newId);
  db.tag_feedback.push(...feedback); save(); res.json(tags);
}));

// ---------- process 4: attribute selection ----------
app.get('/api/attribute-sources', wrap((_req, res) => res.json({
  image: tagSummary(db.tags, 'image'), voice: tagSummary(db.tags, 'voice'), literature: db.literature_labels,
})));
app.put('/api/literature-labels', wrap((req, res) => {
  const l = [...new Set((req.body.labels || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  db.literature_labels = l.length ? l : [...DEFAULT_LITERATURE_LABELS]; save(); res.json(db.literature_labels);
}));
app.put('/api/attributes', wrap((req, res) => {
  const a = [...new Set((req.body.attributes || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  if (a.length < 2) throw new Error('select at least two attributes');
  db.attributes = a; save(); res.json(a);
}));

// ---------- processes 5 & 6: rating ----------
app.post('/api/ratings/:kind', wrap((req, res) => {
  const kind = kindOk(req.params.kind);
  const ids = new Set(itemIds(kind));
  const rows = (req.body.rows || []).map((r) => validateRatingRow({ ...r, participant: req.body.participant }, db.attributes));
  if (rows.some((r) => !ids.has(r.item_id))) throw new Error('unknown item');
  const at = new Date().toISOString();
  db.ratings_raw[kind].push(...rows.map((r) => ({ ...r, at })));
  save(); res.json({ added: rows.length });
}));
app.get('/api/ratings/:kind/raw', wrap((req, res) => res.json(db.ratings_raw[kindOk(req.params.kind)])));
app.get('/api/ratings/:kind', wrap((req, res) => {
  const kind = kindOk(req.params.kind);
  const table = aggregateRatings(db.ratings_raw[kind], db.attributes, itemIds(kind));
  if (req.query.format === 'csv') return res.type('text/csv').send(toCsv(table));
  res.json(table);
}));

// ---------- process 7: perceptual factors ----------
const imageRatings = () => aggregateRatings(db.ratings_raw.image, db.attributes, itemIds('image'));
app.get('/api/factors', wrap((req, res) => res.json(extractFactors(imageRatings(), { nFactors: Number(req.query.n) || undefined }))));

// ---------- processes 8 & 9: voice matching ----------
const withRobot = (m) => m.map((x) => ({ ...x, config: { ...x.config, history: undefined }, robot: db.robot_images.find((r) => r.id === x.config.robot_id) }));
app.post('/api/match/visual', wrap((req, res) => {
  res.json(withRobot(matchByVisual(String(req.body.robot_id), db.voice_configs, db.image_features)));
}));
app.post('/api/match/profile', wrap((req, res) => {
  const factors = extractFactors(imageRatings(), { nFactors: Number(req.body.n_factors) || undefined });
  res.json({ factors: factors.factors, matches: withRobot(matchByProfile(req.body.target, factors, db.voice_configs)) });
}));

app.get('/api/health', wrap(async (_req, res) => res.json({ ok: true, say_voices: await getAvailableVoices() })));

const PORT = Number(process.env.PORT || 5173);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
