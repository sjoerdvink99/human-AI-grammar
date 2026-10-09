import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from './models.js';
import * as T from './tools.js';
import { getDb, save, setMemories, newId, saveDataUrl, mediaPath, MEDIA_DIR, DATA_DIR } from './store.js';

const app = express();
app.use(express.json({ limit: '40mb' }));
const root = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(root, '..', 'public')));
app.use('/media', express.static(MEDIA_DIR));
const FRAMES = path.join(DATA_DIR, 'frames');
fs.mkdirSync(FRAMES, { recursive: true });

const h = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) { console.error(e); res.status(e.status || 500).json({ error: e.message }); }
};
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const need = (v, what) => { if (v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) throw bad(`Missing ${what}`); return v; };

// ---------- profile ----------
app.get('/api/state', h(() => {
  const db = getDb();
  return { profile: db.profile, memories: db.memories, stories: db.stories };
}));
app.put('/api/profile', h((req) => {
  const db = getDb();
  const allowed = ['savedPlaces', 'settings'];
  for (const k of allowed) if (k in req.body) db.profile[k] = req.body[k];
  save();
  return db.profile;
}));

// ---------- Process 1: interests -> triggers ----------
app.post('/api/p1/questions', h(async (req) => ({ questions: await M.model7_generateQuestions(need(req.body.interviewPrompt, 'prompt')) })));
app.post('/api/p1/triggers', h(async (req) => {
  const { questions = [], answers = [] } = req.body;
  const interviewAnswers = questions.map((q, i) => `Q: ${q}\nA: ${answers[i] || '(skipped)'}`).join('\n\n');
  if (!answers.some((a) => a && a.trim())) throw bad('Answer at least one question');
  return { candidateTriggers: await M.model7_generateTriggers(interviewAnswers) };
}));
app.put('/api/p1/triggers', h((req) => { // human select -> r5*
  const db = getDb();
  db.profile.triggers = M.validateTriggers(need(req.body.triggers, 'triggers')).map((t, i) => ({ ...t, id: req.body.triggers[i]?.id || t.id }));
  save();
  return db.profile;
}));

// ---------- Process 2: purpose -> goal -> style ----------
app.post('/api/p2/purposes', h(async (req) => ({ purposes: await M.model7_generatePurposes(need(req.body.purposePrompt, 'prompt')) })));
app.post('/api/p2/goal', h(async (req) => {
  const db = getDb();
  db.profile.purpose = need(req.body.purposeChoice, 'purpose');
  db.profile.journalGoal = await M.model7_translateGoal(db.profile.purpose);
  save();
  return db.profile;
}));
app.post('/api/p2/styles', h(async () => ({ samples: await M.model7_generateStyleSamples(need(getDb().profile.journalGoal, 'journal goal (choose a purpose first)')) })));
app.post('/api/p2/style-guide', h(async (req) => {
  const db = getDb();
  const choice = need(req.body.styleChoice, 'style choice');
  db.profile.style = choice;
  db.profile.styleGuide = await M.model7_translateStyleGuide(db.profile.journalGoal, choice);
  save();
  return db.profile;
}));
app.put('/api/p2/goal', h((req) => { // allow direct edits of r9 / r12
  const db = getDb();
  if (typeof req.body.journalGoal === 'string') db.profile.journalGoal = req.body.journalGoal;
  if (typeof req.body.styleGuide === 'string') db.profile.styleGuide = req.body.styleGuide;
  save();
  return db.profile;
}));

// ---------- Process 3: sensing -> labels -> capture decision ----------
app.post('/api/p3/sense', h(async (req) => {
  const db = getDb();
  const { frame, location, ambient, speech } = req.body;
  const triggers = need(db.profile.triggers, 'triggers (set them up in Setup first)');
  const framePath = path.join(FRAMES, `${newId('f')}.jpg`);
  const m = String(need(frame, 'frame')).match(/^data:image\/\w+;base64,(.+)$/s);
  if (!m) throw bad('Invalid frame');
  fs.writeFileSync(framePath, Buffer.from(m[1], 'base64'));
  const t0 = Date.now();
  try {
    // model_1, model_2, model_3 read different inputs and are run concurrently.
    const [visualLabels, speechLabel, soundLabels] = await Promise.all([
      M.model1_extractVisualLabels(framePath, triggers),
      M.model2_assignSpeechLabel(speech),
      M.model3_assignSoundLabels(ambient),
    ]);
    const visited = db.memories.map((x) => x.moment.location).filter(Boolean);
    const placeLabel = T.tool3_extractPlaceLabel(location, db.profile.savedPlaces, visited);
    const decision = T.tool1_evaluateTriggers({ visualLabels, speechLabel, soundLabels, placeLabel }, triggers);
    const result = { at: new Date().toISOString(), visualLabels, speechLabel, soundLabels, placeLabel, decision, ms: Date.now() - t0 };
    db.senseLog = [...(db.senseLog || []), result].slice(-50);
    save();
    return result;
  } finally { fs.rmSync(framePath, { force: true }); }
}));

// ---------- Process 5: capture -> memory ----------
app.post('/api/p5/moments', h(async (req) => {
  const db = getDb();
  const { photo, voiceNote, ambientAudio, ambientFeatures, location, time, transcriptHint, trigger } = req.body;
  const photoFile = saveDataUrl(need(photo, 'photo'), 'photo');
  const voiceFile = saveDataUrl(voiceNote, 'voice');
  const ambientFile = saveDataUrl(ambientAudio, 'ambient');
  const when = Number.isFinite(time) ? time : Date.now();
  const trace = [];
  const step = async (name, fn) => { const t = Date.now(); const r = await fn(); trace.push({ step: name, ms: Date.now() - t }); return r; };

  const voiceTranscript = await step('model_4 translate', () => M.model4_translateSpeech({ audioPath: voiceFile && mediaPath(voiceFile), transcriptHint }));
  const visited = db.memories.map((x) => x.moment.location).filter(Boolean);
  const placeLabel = T.tool3_extractPlaceLabel(location, db.profile.savedPlaces, visited);
  const { contextTags, contextSummary } = await step('tool_2 extract', () => T.tool2_extractContext({ transcript: voiceTranscript, location, time: when, placeLabel, soundLevel: ambientFeatures?.rms }));
  const [photoCaption, soundLabels] = await Promise.all([
    step('model_5 generate', () => M.model5_generateCaption(mediaPath(photoFile), contextSummary)),
    step('model_3 assign', () => M.model3_assignSoundLabels({ features: ambientFeatures })),
  ]);
  const moment = T.tool1_composeMoment({ time: when, location, trigger, voiceTranscript, contextTags, contextSummary, photoCaption, soundLabel: soundLabels[0], loudness: ambientFeatures?.rms });
  const { entry, followUp } = await step('model_6 generate', () => M.model6_generateEntry({ moment, photoPath: mediaPath(photoFile), styleGuide: db.profile.styleGuide, memories: db.memories }));
  const { memories, memory } = T.tool1_expandMemories(db.memories, { id: newId('m'), moment, photo: photoFile, voiceNote: voiceFile, ambientAudio: ambientFile, entry, followUp });
  setMemories(memories);
  return { memory, trace };
}));

app.delete('/api/memories/:id', h((req) => {
  const db = getDb();
  setMemories(db.memories.filter((m) => m.id !== req.params.id));
  return { ok: true };
}));

// ---------- Process 6: voice reply -> revised entry (loop) ----------
app.post('/api/p6/memories/:id/reply', h(async (req) => {
  const db = getDb();
  const memory = db.memories.find((m) => m.id === req.params.id);
  if (!memory) throw Object.assign(new Error('Memory not found'), { status: 404 });
  const replyAudio = saveDataUrl(req.body.replyAudio, 'reply');
  const replyText = need(await M.model4_translateSpeech({ audioPath: replyAudio && mediaPath(replyAudio), transcriptHint: req.body.transcriptHint }), 'reply text (no speech recognised — type it instead)');
  const question = memory.followUp;
  const { entry, followUp } = await M.model6_modifyEntry({ entry: memory.entry, followUp: question, replyText, styleGuide: db.profile.styleGuide });
  T.tool1_modifyMemory(memory, { entry, followUp, question, replyText, replyAudio });
  save();
  return { memory };
}));
app.post('/api/memories/:id/revert', h((req) => { // restore an earlier version of r35
  const db = getDb();
  const memory = db.memories.find((m) => m.id === req.params.id);
  const v = memory?.versions[req.body.index];
  if (!v) throw bad('No such version');
  memory.entry = v.entry; memory.followUp = v.followUp;
  memory.versions.push({ ...v, at: new Date().toISOString(), reason: `reverted to v${req.body.index + 1}` });
  save();
  return { memory };
}));

// ---------- Process 7: themes -> story ----------
app.post('/api/p7/themes', h(async () => {
  const db = getDb();
  if (db.memories.length < 1) throw bad('Capture some memories first');
  return { themes: await M.model6_extractThemes({ memories: db.memories, journalGoal: db.profile.journalGoal }) };
}));
app.post('/api/p7/stories', h(async (req) => {
  const db = getDb();
  const themes = need(req.body.themes, 'selected themes');
  const { title, story } = await M.model6_generateStory({ themes, memories: db.memories, styleGuide: db.profile.styleGuide });
  const rec = { id: newId('s'), createdAt: new Date().toISOString(), title, story, themes, memoryIds: [...new Set(themes.flatMap((t) => t.memoryIds))], versions: [{ title, story, at: new Date().toISOString(), reason: 'generated' }] };
  db.stories.push(rec);
  save();
  return { story: rec };
}));
app.delete('/api/stories/:id', h((req) => { const db = getDb(); db.stories = db.stories.filter((s) => s.id !== req.params.id); save(); return { ok: true }; }));

// ---------- Process 8: voice edit of story (loop) ----------
app.post('/api/p8/stories/:id/edit', h(async (req) => {
  const db = getDb();
  const s = db.stories.find((x) => x.id === req.params.id);
  if (!s) throw Object.assign(new Error('Story not found'), { status: 404 });
  const editAudio = saveDataUrl(req.body.editAudio, 'edit');
  const editText = need(await M.model4_translateSpeech({ audioPath: editAudio && mediaPath(editAudio), transcriptHint: req.body.transcriptHint }), 'edit request (no speech recognised — type it instead)');
  const out = await M.model6_modifyStory({ title: s.title, story: s.story, editText });
  Object.assign(s, out);
  s.versions.push({ ...out, at: new Date().toISOString(), reason: editText });
  save();
  return { story: s };
}));

// ---------- Process 9: compose story page ----------
app.get('/api/p9/stories/:id/page', (req, res) => {
  const db = getDb();
  const s = db.stories.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).send('Story not found');
  if (req.query.download) {
    // self-contained file: inline the photos as data URLs
    const mime = { png: 'image/png', webp: 'image/webp' };
    const inline = (m) => `data:${mime[m.photo.split('.').pop()] || 'image/jpeg'};base64,${fs.readFileSync(mediaPath(m.photo)).toString('base64')}`;
    res.setHeader('Content-Disposition', `attachment; filename="story-${s.id}.html"`);
    return res.type('html').send(T.tool1_composeStoryPage(s, db.memories, inline));
  }
  res.type('html').send(T.tool1_composeStoryPage(s, db.memories));
});

const PORT = Number(process.env.PORT || 5173);
app.listen(PORT, () => console.log(`Moments running at http://localhost:${PORT}`));
