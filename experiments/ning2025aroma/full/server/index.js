import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import * as tools from './tools.js';
import * as models from './models.js';
import { MODEL_FOR_ROLE } from './llm.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '200mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(e.status || 500).json({ error: e.message || String(e) });
});

function saveDataUrl(dataUrl, file) {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw Object.assign(new Error('expected an image data URL'), { status: 400 });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
  return file;
}

async function inBatches(items, size, parallel, fn, onProgress) {
  const batches = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  const results = new Array(batches.length);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, batches.length) }, async () => {
    while (next < batches.length) {
      const b = next++;
      results[b] = await fn(batches[b]);
      onProgress?.(++done, batches.length);
    }
  }));
  return results.flat();
}

app.get('/api/config', (req, res) => res.json({ models: MODEL_FOR_ROLE }));

// ================================================================ process 1
// (video_recipe_1) → tool_1 extract → tool_2 extract → model_1 extract~ → model_2 extract~ → tool_1 compose → (recipe_knowledge_1)

app.get('/api/recipes', (req, res) => res.json(store.listRecipes()));

/** Upload video_recipe (raw body). */
app.post('/api/recipes', wrap(async (req, res) => {
  const id = store.newId();
  const ext = String(req.query.ext || 'mp4').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'mp4';
  const dir = store.recipeDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `video.${ext}`);
  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(file);
    req.pipe(ws);
    ws.on('finish', resolve);
    ws.on('error', reject);
    req.on('error', reject);
  });
  store.saveRecipeState(id, { id, title: String(req.query.title || 'Untitled recipe').slice(0, 200), video: `video.${ext}`, created: new Date().toISOString(), progress: 'uploaded' });
  res.json({ id });
}));

app.get('/api/recipes/:id', wrap(async (req, res) => {
  const state = store.loadRecipeState(req.params.id);
  if (!state) return res.status(404).json({ error: 'not found' });
  res.json({ state, recipe_knowledge: store.loadRecipeKnowledge(req.params.id) });
}));

app.get('/media/recipes/:id/video', wrap(async (req, res) => {
  const st = store.loadRecipeState(req.params.id);
  if (!st) return res.status(404).end();
  res.sendFile(path.join(store.recipeDir(req.params.id), st.video));
}));
app.get('/media/recipes/:id/keyframes/:n', wrap(async (req, res) => {
  const n = Number.parseInt(req.params.n, 10);
  res.sendFile(path.join(store.keyframeDir(req.params.id), `${n}.jpg`));
}));

/** tool_1 extract (server half): captions or ASR chunks → transcript sentences. */
app.post('/api/recipes/:id/transcript', wrap(async (req, res) => {
  const id = req.params.id;
  const st = store.loadRecipeState(id);
  const cues = req.body.captions ? tools.parseCaptions(req.body.captions) : (req.body.cues || []);
  const transcript = tools.tool1_segmentTranscript(cues);
  if (!transcript.length) return res.status(422).json({ error: 'No speech found in the captions or transcription.' });
  Object.assign(st, { transcript, duration: Number(req.body.duration) || null, progress: 'transcript' });
  store.saveRecipeState(id, st);
  res.json({ transcript });
}));

/** tool_2 extract: keyframes chosen in the browser are stored, one per sentence. */
app.post('/api/recipes/:id/keyframes', wrap(async (req, res) => {
  const id = req.params.id;
  const st = store.loadRecipeState(id);
  const keyframes = [];
  for (const f of req.body.frames || []) {
    const n = Number.parseInt(f.index, 10);
    saveDataUrl(f.dataUrl, path.join(store.keyframeDir(id), `${n}.jpg`));
    keyframes[n] = { index: n, time: f.time, url: `/media/recipes/${id}/keyframes/${n}` };
  }
  Object.assign(st, { keyframes, progress: 'keyframes' });
  store.saveRecipeState(id, st);
  res.json({ keyframes });
}));

/** model_1 extract~: keyframes + transcript → visual_descriptions. */
app.post('/api/recipes/:id/visual', wrap(async (req, res) => {
  const id = req.params.id;
  const st = store.loadRecipeState(id);
  const items = st.transcript.filter((s) => st.keyframes?.[s.index]).map((s) => ({
    index: s.index, text: s.text, keyframePath: path.join(store.keyframeDir(id), `${s.index}.jpg`),
  }));
  const out = await inBatches(items, 6, 3, models.model1_extractVisual, (d, n) => {
    const cur = store.loadRecipeState(id); cur.progress = `visual ${d}/${n}`; store.saveRecipeState(id, cur);
  });
  const fresh = store.loadRecipeState(id);
  fresh.visual_descriptions = st.transcript.map((s) => out.find((o) => o.index === s.index)?.description || '');
  fresh.ingredients = out.flatMap((o) => o.ingredients);
  fresh.progress = 'visual';
  store.saveRecipeState(id, fresh);
  res.json({ visual_descriptions: fresh.visual_descriptions, ingredients: fresh.ingredients });
}));

/** model_2 extract~: recipe_audio (as spectrograms + features) → sound_descriptions. */
app.post('/api/recipes/:id/sound', wrap(async (req, res) => {
  const id = req.params.id;
  const st = store.loadRecipeState(id);
  const items = (req.body.segments || []).map((s) => {
    const n = Number.parseInt(s.index, 10);
    return {
      index: n,
      text: st.transcript.find((t) => t.index === n)?.text || '',
      features: s.features,
      spectrogramPath: saveDataUrl(s.dataUrl, path.join(store.spectrogramDir(id), `${n}.png`)),
    };
  });
  const out = await inBatches(items, 6, 3, models.model2_extractSound, (d, n) => {
    const cur = store.loadRecipeState(id); cur.progress = `sound ${d}/${n}`; store.saveRecipeState(id, cur);
  });
  const fresh = store.loadRecipeState(id);
  fresh.sound_descriptions = st.transcript.map((s) => out.find((o) => o.index === s.index)?.sound || '');
  fresh.progress = 'sound';
  store.saveRecipeState(id, fresh);
  res.json({ sound_descriptions: fresh.sound_descriptions });
}));

/** tool_1 compose: → recipe_knowledge (JSON). Optional human edits to descriptions are accepted. */
app.post('/api/recipes/:id/compose', wrap(async (req, res) => {
  const id = req.params.id;
  const st = store.loadRecipeState(id);
  if (!st.transcript) return res.status(409).json({ error: 'transcript missing' });
  const recipe_knowledge = tools.tool1_composeRecipe({
    title: req.body.title || st.title,
    duration: st.duration,
    transcript: st.transcript,
    visual_descriptions: st.visual_descriptions,
    sound_descriptions: st.sound_descriptions,
    keyframes: st.transcript.map((s) => st.keyframes?.[s.index]?.url || null),
    ingredients: st.ingredients,
  });
  store.saveRecipeKnowledge(id, recipe_knowledge);
  st.progress = 'ready';
  store.saveRecipeState(id, st);
  res.json({ recipe_knowledge });
}));

// ================================================================ sessions (session_memory)

const sessions = new Map(); // in-memory cache so concurrent steps mutate one object
function getSession(id) {
  if (!sessions.has(id)) {
    const s = store.loadSession(id);
    if (!s) throw Object.assign(new Error('session not found'), { status: 404 });
    sessions.set(id, s);
  }
  return sessions.get(id);
}
function getRecipe(session) {
  const r = store.loadRecipeKnowledge(session.recipeId);
  if (!r) throw Object.assign(new Error('recipe not prepared'), { status: 409 });
  return r;
}
const persist = (s) => store.saveSession(s);

app.post('/api/sessions', wrap(async (req, res) => {
  const recipe = store.loadRecipeKnowledge(req.body.recipeId);
  if (!recipe) return res.status(409).json({ error: 'Prepare the recipe first.' });
  const s = tools.createSession(store.newId(), req.body.recipeId);
  s.threads = {};
  sessions.set(s.id, s);
  persist(s);
  res.json({ session: s, recipe_knowledge: recipe });
}));

app.get('/api/sessions/:id', wrap(async (req, res) => res.json(getSession(req.params.id))));

// ================================================================ process 2
// recipe_knowledge + camera_stream + session_memory → model_3 extract~ → model_3 evaluate → tool_6 compose → model_4 generate~ → (tool_4 in browser)

app.post('/api/sessions/:id/observe', wrap(async (req, res) => {
  const session = getSession(req.params.id);
  const recipe = getRecipe(session);
  const framePath = saveDataUrl(req.body.frame, path.join(store.SESSIONS_DIR, session.id, `frame-${Date.now()}.jpg`));
  try {
    const scene_observation = await models.model3_extractScene({ framePath, recipe });
    const recentHistory = session.entries.slice(-6).map(tools.entryToBrief);
    const alignment = await models.model3_evaluateAlignment({ recipe, scene_observation, recentHistory });
    tools.tool6_composeObservation(session, scene_observation, alignment);
    persist(session);

    let alert = null;
    if (alignment.should_alert) {
      const key = `${alignment.step_index}:${alignment.status}`;
      const last = session.last_alert;
      const repeated = last && last.key === key && Date.now() - last.at < 45000;
      if (!repeated) {
        alert = await models.model4_generateAlert({ recipe, scene_observation, alignment });
        session.last_alert = { key, at: Date.now(), text: alert };
        persist(session);
      }
    }
    res.json({ scene_observation, alignment, alert, memory_version: session.version });
  } finally {
    // keep only the five most recent frames on disk
    const dir = path.dirname(framePath);
    const frames = fs.readdirSync(dir).filter((f) => f.startsWith('frame-')).sort();
    for (const f of frames.slice(0, -5)) fs.rmSync(path.join(dir, f), { force: true });
  }
}));

// ================================================================ process 3
// query → model_4 assign → tool_6 match → tool_1 compose → model_4 generate~ → (tool_4) → tool_6 compose

app.post('/api/sessions/:id/ask', wrap(async (req, res) => {
  const session = getSession(req.params.id);
  const recipe = getRecipe(session);
  const query = String(req.body.query || '').trim();
  if (!query) return res.status(400).json({ error: 'empty question' });
  const scene_observation = session.scene_observation;
  const event = await models.model4_assignEvent({ query, scene_observation });
  const retrieved_context = tools.tool6_match(session, query, event);
  const grounded_prompt = tools.tool1_composeGroundedPrompt({ recipe, scene_observation, query, event, retrieved_context });
  const answer = await models.model4_generateAnswer(grounded_prompt);
  const thread_id = `t${Object.keys(session.threads).length + 1}`;
  session.threads[thread_id] = { id: thread_id, query, event, answers: [answer], followups: [], open: true };
  tools.tool6_composeConversation(session, { thread_id, role: 'cook', text: query, event });
  tools.tool6_composeConversation(session, { thread_id, role: 'assistant', text: answer, event });
  persist(session);
  res.json({ thread_id, event, retrieved_context, grounded_prompt, answer, memory_version: session.version });
}));

// ================================================================ process 4 (loop)
// answer_n + followup → model_4 assign → model_4 modify~ → (tool_4) → tool_6 compose → back to answer + session_memory

app.post('/api/sessions/:id/followup', wrap(async (req, res) => {
  const session = getSession(req.params.id);
  const recipe = getRecipe(session);
  const thread = session.threads[req.body.thread_id];
  if (!thread) return res.status(404).json({ error: 'no such conversation' });
  const followup_text = String(req.body.followup_text || '').trim();
  if (!followup_text) return res.status(400).json({ error: 'empty follow-up' });
  const answer = thread.answers[thread.answers.length - 1];
  const followup_event = await models.model4_assignFollowupEvent({ answer, followup_text });
  thread.followups.push({ text: followup_text, followup_event });

  if (followup_event === 'acceptance') {
    thread.open = false;
    tools.tool6_composeConversation(session, { thread_id: thread.id, role: 'cook', text: followup_text, event: followup_event });
    persist(session);
    return res.json({ followup_event, closed: true, answers: thread.answers });
  }
  const conversation = session.entries.filter((e) => e.kind === 'conversation' && e.thread_id === thread.id).map((e) => ({ role: e.role, text: e.text }));
  const revised = await models.model4_modifyAnswer({ answer, followup_text, followup_event, conversation, recipe, scene_observation: session.scene_observation });
  thread.answers.push(revised);
  tools.tool6_composeConversation(session, { thread_id: thread.id, role: 'cook', text: followup_text, event: followup_event });
  tools.tool6_composeConversation(session, { thread_id: thread.id, role: 'assistant', text: revised, event: followup_event });
  persist(session);
  res.json({ followup_event, closed: false, answer: revised, version: thread.answers.length, answers: thread.answers, memory_version: session.version });
}));

app.post('/api/sessions/:id/threads/:tid/close', wrap(async (req, res) => {
  const session = getSession(req.params.id);
  const t = session.threads[req.params.tid];
  if (t) { t.open = false; persist(session); }
  res.json({ ok: true });
}));

// ================================================================ process 5
// memory_query → tool_6 match → model_4 generate~ → (tool_4)

app.post('/api/sessions/:id/recall', wrap(async (req, res) => {
  const session = getSession(req.params.id);
  const memory_query = String(req.body.memory_query || '').trim();
  if (!memory_query) return res.status(400).json({ error: 'empty question' });
  const m = tools.tool6_match(session, memory_query, 'memory', { k: 12 });
  const elapsed = Math.round((Date.now() - Date.parse(session.created)) / 1000);
  const memory_evidence = { ...m, now: `${Math.floor(elapsed / 60)}m${String(elapsed % 60).padStart(2, '0')}s into session` };
  const memory_answer = await models.model4_generateMemoryAnswer({ memory_query, memory_evidence });
  res.json({ memory_evidence, memory_answer });
}));

// ================================================================ process 6
// clip_query + recipe_knowledge → model_4 match → clip_selection → (tool_5 in browser)

app.post('/api/sessions/:id/clip', wrap(async (req, res) => {
  const session = getSession(req.params.id);
  const recipe = getRecipe(session);
  const clip_query = String(req.body.clip_query || '').trim();
  if (!clip_query) return res.status(400).json({ error: 'empty request' });
  const clip_selection = await models.model4_matchClip({ clip_query, recipe });
  res.json({ clip_selection, video_url: `/media/recipes/${session.recipeId}/video` });
}));

const PORT = Number(process.env.PORT || 3000);
const server = app.listen(PORT, () => console.log(`System X cooking assistant on http://localhost:${PORT}`));
server.requestTimeout = 0; // preprocessing calls can take minutes
server.headersTimeout = 0;
