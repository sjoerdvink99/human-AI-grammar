import express from 'express';
import multer from 'multer';
import { parseWatchHistory, extractVideoUrls, extractVideoIds, filterWindow, composeWeekly } from './src/pipeline.js';
import { fetchVideoMetadata } from './src/metadata.js';
import {
  generateSummary, expandImagePrompt, generateImage, modifyImage,
  generateFollowup, summarizeSession, chatReply,
} from './src/models.js';
import { selectStage, STAGES } from './src/stageGuide.js';
import * as store from './src/store.js';

export const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 80 * 1024 * 1024 } });
app.use(express.json({ limit: '1mb' }));
app.use((req, _res, next) => { req.body ??= {}; next(); });
app.use(express.static('public'));

const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: e.message }); });

async function getAnalysis(req, res) {
  const a = await store.load(req.params.id);
  if (!a) res.status(404).json({ error: 'Analysis not found' });
  return a;
}

const currentImage = a => a.images.find(i => i.version === a.currentImageVersion) || a.images.at(-1);

// ---------- Process 1: Generate reflective summaries and images ----------
app.post('/api/analyses', upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a watch-history file' });
  const weeks = [1, 4, 12].includes(Number(req.body.weeks)) ? Number(req.body.weeks) : 4;
  // watch_history_1
  const watchHistory = parseWatchHistory(req.file.buffer.toString('utf8'));
  // [tool_1 extract] -> video_urls_1*
  const videoUrls = extractVideoUrls(watchHistory);
  // [tool_1 extract] -> video_ids_1*
  const videoIds = filterWindow(extractVideoIds(videoUrls), weeks);
  if (!videoIds.length) return res.status(400).json({ error: 'No YouTube videos found in this file.' });

  const a = {
    id: store.newId(), createdAt: new Date().toISOString(), weeks, status: 'fetching', progress: '',
    stats: { entries: watchHistory.entries.length, urls: videoUrls.length, ids: videoIds.length },
    videoMetadata: [], weeklyMetadata: null, summary: null, imagePrompt: null,
    images: [], currentImageVersion: null,
    reflection: null, chat: [],
  };
  await store.save(a);
  res.status(202).json({ id: a.id });
  runProcess1(a, videoIds); // continues in background; client polls
}));

async function runProcess1(a, videoIds) {
  try {
    // [tool_2 execute] -> video_metadata_1*
    let last = 0;
    a.videoMetadata = await fetchVideoMetadata(videoIds, (done, total) => {
      a.progress = `${done}/${total} videos`;
      if (Date.now() - last > 1500) { last = Date.now(); store.save(a); }
    });
    // [tool_1 compose] -> weekly_metadata_1
    a.weeklyMetadata = composeWeekly(a.videoMetadata);
    await regenerateFromSummary(a);
  } catch (e) {
    a.status = 'error'; a.error = e.message; await store.save(a);
  }
}

async function regenerateFromSummary(a) {
  // [model_1 generate]~ -> summary_1
  a.status = 'summarizing'; a.progress = ''; await store.save(a);
  a.summary = await generateSummary(a.weeklyMetadata);
  await regenerateFromPrompt(a);
}

async function regenerateFromPrompt(a) {
  // [model_1 expand]~ -> image_prompt_1
  a.status = 'prompting'; await store.save(a);
  a.imagePrompt = await expandImagePrompt(a.summary);
  // [model_2 generate]~ -> image_1
  a.status = 'imaging'; await store.save(a);
  const img = await generateImage(a.imagePrompt);
  const version = (a.images.at(-1)?.version || 0) + 1;
  a.images.push({ version, ...img, source: 'generated', createdAt: new Date().toISOString() });
  a.currentImageVersion = version;
  a.status = 'ready'; a.error = null; await store.save(a);
}

function background(a, fn) {
  fn(a).catch(async e => { a.status = 'error'; a.error = e.message; await store.save(a); });
}

app.get('/api/analyses', wrap(async (_req, res) => res.json(await store.list())));

app.get('/api/analyses/:id', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  const { videoMetadata, ...rest } = a;
  res.json({ ...rest, stages: STAGES.map(s => s.title) });
}));

// Regeneration controls for the generative steps of process 1.
app.post('/api/analyses/:id/regenerate', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  if (!a.weeklyMetadata) return res.status(409).json({ error: 'Metadata not ready yet' });
  if (!['ready', 'error'].includes(a.status)) return res.status(409).json({ error: 'Generation already running' });
  const from = req.body.from === 'image' && a.summary ? 'image' : 'summary';
  a.status = from === 'image' ? 'prompting' : 'summarizing'; await store.save(a);
  background(a, from === 'image' ? regenerateFromPrompt : regenerateFromSummary);
  res.status(202).json({ ok: true });
}));

// ---------- Process 2: Correct reflective image ----------
app.post('/api/analyses/:id/image/correct', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  // [human specify] -> correction_1
  const correction = String(req.body.correction || '').trim();
  if (correction.length < 3) return res.status(400).json({ error: 'Describe what is missing, distracting or inaccurate.' });
  const base = currentImage(a);
  if (!base) return res.status(409).json({ error: 'No image yet' });
  // [model_2 modify]~ -> image_2
  const img = await modifyImage(base, correction);
  const version = a.images.at(-1).version + 1;
  a.images.push({ version, ...img, source: 'corrected', basedOn: base.version, correction, createdAt: new Date().toISOString() });
  a.currentImageVersion = version;
  await store.save(a);
  res.json({ version });
}));

// Keep earlier versions; let the user choose which version is current (revert).
app.post('/api/analyses/:id/image/current', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  const v = Number(req.body.version);
  if (!a.images.some(i => i.version === v)) return res.status(400).json({ error: 'Unknown version' });
  a.currentImageVersion = v; await store.save(a);
  res.json({ ok: true });
}));

// ---------- Process 3: Guided reflection (Gibbs' Reflective Cycle) ----------
function reflectionContext(a) {
  const img = currentImage(a);
  return { summary: a.summary, imageDescription: img?.description || '(no description)', reflectionLog: a.reflection.log };
}

app.post('/api/analyses/:id/reflection/start', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  if (!a.summary || !a.images.length) return res.status(409).json({ error: 'Summary and image are needed first' });
  // [tool_1 select] -> stage_guide_1 + reflection_log_1
  a.reflection = { stageIndex: 0, stage: selectStage(0), phase: 'entry', log: [], imageVersion: a.currentImageVersion, sessionSummary: null, startedAt: new Date().toISOString() };
  a.chat = [];
  await store.save(a);
  res.json(a.reflection);
}));

app.post('/api/analyses/:id/reflection/entry', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  const r = a.reflection;
  if (!r || r.phase !== 'entry') return res.status(409).json({ error: 'Not expecting an entry now' });
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Write something first' });
  // [human specify] -> reflection_log_2
  const log = [...r.log, { stage: r.stage.title, kind: 'entry', text }];
  // [model_1 generate]~ -> followup_1
  const followup = await generateFollowup({ ...reflectionContext(a), stageGuide: r.stage, reflectionLog: log });
  r.log = [...log, { stage: r.stage.title, kind: 'followup', text: followup }];
  r.phase = 'answer';
  await store.save(a);
  res.json(r);
}));

app.post('/api/analyses/:id/reflection/answer', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  const r = a.reflection;
  if (!r || r.phase !== 'answer') return res.status(409).json({ error: 'Not expecting an answer now' });
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Write an answer first' });
  // [human specify] -> reflection_log_3
  r.log.push({ stage: r.stage.title, kind: 'answer', text });
  // [tool_1 select] -> next stage_guide (loop) or end of cycle
  r.stageIndex += 1;
  r.stage = selectStage(r.stageIndex);
  r.phase = r.stage ? 'entry' : 'summarizing';
  await store.save(a);
  res.json(r);
  if (!r.stage) background(a, finishSession);
}));

async function finishSession(a) {
  // [model_1 generate]~ -> session_summary_1
  a.reflection.sessionSummary = await summarizeSession(reflectionContext(a));
  a.reflection.phase = 'done';
  await store.save(a);
}

app.post('/api/analyses/:id/reflection/summary/retry', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  if (a.reflection?.phase !== 'summarizing') return res.status(409).json({ error: 'Nothing to retry' });
  await finishSession(a);
  res.json(a.reflection);
}));

// ---------- Process 4: Free-form reflection chat ----------
app.post('/api/analyses/:id/chat', wrap(async (req, res) => {
  const a = await getAnalysis(req, res); if (!a) return;
  if (!a.reflection?.sessionSummary) return res.status(409).json({ error: 'Finish a guided reflection first' });
  // [human specify] -> chat_message_1
  const message = String(req.body.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Empty message' });
  // [model_1 generate]~ -> chat_reply_1
  const reply = await chatReply({ sessionSummary: a.reflection.sessionSummary, chatMessage: message, history: a.chat });
  a.chat.push({ role: 'user', text: message }, { role: 'assistant', text: reply });
  await store.save(a);
  res.json({ reply });
}));

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
