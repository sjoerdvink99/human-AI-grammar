import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getState, save, reset, PHOTO_DIR, DATA_DIR } from './state.js';
import { OBJECT_CLASSES, SOUND_CLASSES } from './vocab.js';
import * as setup from './processes/setup.js';
import { analyzeMoment, markCaptured } from './processes/capture.js';
import { analyzeAndSaveMoment, enrichMoment, MAX_QUESTIONS } from './processes/moments.js';
import { listMomentOptions, draftBlog, reviseBlog, revertBlog } from './processes/blog.js';
import { exportDocx } from './tools/export.js';

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static('public'));
app.use('/photos', express.static(PHOTO_DIR));

const TMP = path.join(DATA_DIR, 'tmp');
fs.mkdirSync(TMP, { recursive: true });
const writeJpeg = (file, dataUrl) => fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
const newId = () => `m${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;

const route = (fn) => async (req, res) => {
  try { res.json(await fn(req)); } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
};

app.get('/api/state', route(() => ({ ...getState(), vocab: { objects: OBJECT_CLASSES, sounds: SOUND_CLASSES }, MAX_QUESTIONS })));
app.post('/api/reset', route(() => { reset(); return { ok: true }; }));

// ---------- process 1 ----------
app.post('/api/interests/questions', route(async (req) => {
  const st = getState();
  st.travel_preferences = req.body.travel_preferences || '';
  st.interest_questions = await setup.generateInterestQuestions(st.travel_preferences);
  st.interest_answers = []; save();
  return { interest_questions: st.interest_questions };
}));
app.post('/api/interests/options', route(async (req) => {
  const st = getState();
  st.interest_answers = req.body.interest_answers;
  st.interest_options = await setup.generateInterestOptions(st.interest_answers);
  save();
  return { interest_options: st.interest_options };
}));
app.post('/api/interests/categories', route(async (req) => {
  const st = getState();
  const { objects = [], sounds = [] } = req.body;
  st.interest_categories = { objects: [...new Set(objects)].filter((o) => OBJECT_CLASSES.includes(o)), sounds: [...new Set(sounds)].filter((s) => SOUND_CLASSES.includes(s)) };
  save();
  return { interest_categories: st.interest_categories };
}));

// ---------- process 2 ----------
app.post('/api/style/writing-examples', route(async (req) => {
  const st = getState();
  st.style_preferences = req.body.style_preferences || '';
  st.writing_examples = await setup.generateWritingExamples(st.style_preferences);
  st.writing_choice = null; st.question_examples = []; st.question_choice = null;
  save();
  return { writing_examples: st.writing_examples };
}));
app.post('/api/style/writing-choice', route(async (req) => {
  const st = getState();
  const choice = st.writing_examples[req.body.index];
  if (!choice) throw new Error('invalid choice');
  st.writing_choice = choice.name;
  st.writing_style = await setup.translateWritingChoice(choice);
  st.question_examples = await setup.generateQuestionExamples(st.writing_style);
  save();
  return { writing_style: st.writing_style, question_examples: st.question_examples };
}));
app.post('/api/style/question-choice', route(async (req) => {
  const st = getState();
  const choice = st.question_examples[req.body.index];
  if (!choice) throw new Error('invalid choice');
  st.question_choice = choice.name;
  st.question_style = await setup.translateQuestionChoice(choice, st.writing_style);
  save();
  return { question_style: st.question_style };
}));

// ---------- process 3 ----------
let analyzing = false;
app.post('/api/analyze', route(async (req) => {
  if (analyzing) return { busy: true };
  analyzing = true;
  try {
    const { frame, gray, gaze, ambient_audio, speech } = req.body;
    const framePath = path.join(TMP, `frame-${Date.now()}.jpg`);
    writeJpeg(framePath, frame);
    const result = await analyzeMoment({ framePath, gray, gaze, ambient_audio, speech, interest_categories: getState().interest_categories });
    let photoId = null;
    if (result.interest.interesting) {
      // tool_1 execute: capture the analysed frame as photo_1; client shows comment_invitation_1
      photoId = newId();
      fs.renameSync(framePath, path.join(PHOTO_DIR, `${photoId}.jpg`));
      markCaptured();
    } else fs.unlinkSync(framePath);
    return { ...result, photoId };
  } finally { analyzing = false; }
}));

// ---------- process 4 (tool_1 execute for a manual capture command) ----------
app.post('/api/photos', route((req) => {
  const id = req.body.replaceId && /^m[a-z0-9]+$/.test(req.body.replaceId) ? req.body.replaceId : newId();
  writeJpeg(path.join(PHOTO_DIR, `${id}.jpg`), req.body.photo);
  markCaptured();
  return { photoId: id };
}));
// invitation ignored → photo fades / is discarded
app.post('/api/photos/:id/discard', route((req) => {
  const id = req.params.id;
  if (!getState().moment_records.some((m) => m.id === id)) fs.rmSync(path.join(PHOTO_DIR, `${id}.jpg`), { force: true });
  return { ok: true };
}));

// ---------- process 5 ----------
app.post('/api/moments', route((req) => analyzeAndSaveMoment(req.body)));
// ---------- process 6 ----------
app.post('/api/moments/:id/answer', route((req) => enrichMoment(req.params.id, req.body.answer)));
app.delete('/api/moments/:id', route((req) => {
  const st = getState();
  st.moment_records = st.moment_records.filter((m) => m.id !== req.params.id);
  fs.rmSync(path.join(PHOTO_DIR, `${req.params.id}.jpg`), { force: true });
  save(); return { ok: true };
}));

// ---------- process 7 ----------
app.post('/api/blog/options', route(async () => ({ moment_options: await listMomentOptions() })));
app.post('/api/blog/draft', route(async (req) => ({ blog: await draftBlog(req.body.selected_moments || []) })));
// ---------- process 8 ----------
app.post('/api/blog/revise', route(async (req) => ({ blog: await reviseBlog(req.body.revision) })));
app.post('/api/blog/revert', route(async (req) => ({ blog: revertBlog(req.body.index) })));
app.post('/api/blog/accept', route(() => { const st = getState(); st.blog.accepted = true; save(); return { blog: st.blog }; }));
// ---------- process 9 ----------
app.get('/api/blog/export', async (req, res) => {
  try {
    const buf = await exportDocx();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', 'attachment; filename="travel-blog.docx"');
    res.send(buf);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`System X running on http://localhost:${PORT}`));
