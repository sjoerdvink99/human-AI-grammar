import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { existsSync, unlinkSync } from 'node:fs';
import { DATA_DIR, AUDIO_DIR, dataPath, saveBase64, store } from './store.ts';
import * as onboarding from './processes/onboarding.ts';
import { senseRound } from './processes/sensing.ts';
import { answerQuestion, pending, startMoment } from './processes/moments.ts';
import * as blog from './processes/blog.ts';
import type { NewMomentRequest, Profile, SenseRequest } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '40mb' }));
app.use('/data', express.static(DATA_DIR));

type Handler = (req: Request, res: Response) => unknown | Promise<unknown>;
const route = (fn: Handler) => async (req: Request, res: Response) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

const updateProfile = (patch: Partial<Profile>) => {
  const p = { ...store.getProfile(), ...patch };
  store.saveProfile(p);
  return p;
};

// ---------- Process 1: interests ----------
app.get('/api/profile', route(() => store.getProfile()));

app.post('/api/p1/questions', route(async (req) => {
  const travelPreferences = String(req.body.travelPreferences ?? '');
  const interestQuestions = await onboarding.model7GenerateInterestQuestions(travelPreferences);
  return updateProfile({ travelPreferences, interestQuestions, interestAnswers: '', interestOptions: [], interestCategories: [] });
}));

app.post('/api/p1/options', route(async (req) => {
  const interestAnswers = String(req.body.interestAnswers ?? ''); // human specify
  const interestOptions = await onboarding.model7GenerateInterestOptions(interestAnswers);
  return updateProfile({ interestAnswers, interestOptions, interestCategories: [] });
}));

app.post('/api/p1/categories', route((req) => {
  const p = store.getProfile();
  const chosen: string[] = Array.isArray(req.body.categories) ? req.body.categories.map(String) : [];
  const interestCategories = chosen.filter((c) => p.interestOptions.includes(c)); // human select: only from the options
  if (!interestCategories.length) throw new Error('Choose at least one interest category.');
  return updateProfile({ interestCategories });
}));

// ---------- Process 2: writing and question style ----------
app.post('/api/p2/examples', route(async (req) => {
  const stylePreferences = String(req.body.stylePreferences ?? '');
  const writingExamples = await onboarding.model7GenerateWritingExamples(stylePreferences);
  return updateProfile({
    stylePreferences, writingExamples, writingChoice: null, writingStyle: '', questionExamples: [], questionChoice: null, questionStyle: '',
  });
}));

app.post('/api/p2/writing-choice', route(async (req) => {
  const p = store.getProfile();
  const i = Number(req.body.index);
  const choice = p.writingExamples[i];
  if (!choice) throw new Error('Invalid choice');
  const writingStyle = await onboarding.model7TranslateWritingStyle(choice);
  return updateProfile({ writingChoice: i, writingStyle, questionExamples: [], questionChoice: null, questionStyle: '' });
}));

app.post('/api/p2/question-examples', route(async () => {
  const p = store.getProfile();
  if (!p.writingStyle) throw new Error('Choose a writing style first.');
  const questionExamples = await onboarding.model7GenerateQuestionExamples(p.writingStyle);
  return updateProfile({ questionExamples, questionChoice: null, questionStyle: '' });
}));

app.post('/api/p2/question-choice', route(async (req) => {
  const p = store.getProfile();
  const i = Number(req.body.index);
  const choice = p.questionExamples[i];
  if (!choice) throw new Error('Invalid choice');
  const questionStyle = await onboarding.model7TranslateQuestionStyle(p.writingStyle, choice);
  return updateProfile({ questionChoice: i, questionStyle });
}));

// ---------- Process 3: passive sensing ----------
app.post('/api/sense', route(async (req) => {
  const body = req.body as SenseRequest;
  if (!body.fpv) throw new Error('No frame');
  const cats = store.getProfile().interestCategories;
  if (!cats.length) throw new Error('Set up your interests (Setup → Interests) before using auto capture.');
  return senseRound(body, cats);
}));

// ---------- Processes 3/4 → 5: moments ----------
app.get('/api/moments', route(() => ({ records: store.getMoments(), pending: [...pending.values()] })));

app.post('/api/moments', route((req) => {
  const body = req.body as NewMomentRequest;
  if (!body.photo) throw new Error('No photo');
  return startMoment(body);
}));

app.delete('/api/moments/pending/:id', route((req) => {
  pending.delete(String(req.params.id));
}));

app.delete('/api/moments/:id', route((req) => {
  const records = store.getMoments();
  const r = records.find((m) => m.id === req.params.id);
  if (!r) throw new Error('moment not found');
  store.saveMoments(records.filter((m) => m !== r));
  for (const u of [r.photoUrl, r.voiceCommentUrl, ...r.qa.map((q) => q.answerAudioUrl)]) {
    if (u && existsSync(dataPath(u))) unlinkSync(dataPath(u));
  }
}));

// ---------- Process 6: question–answer loop ----------
app.post('/api/moments/:id/answer', route((req) =>
  answerQuestion(String(req.params.id), String(req.body.answer ?? ''), req.body.audio ?? null, req.body.mime ?? null),
));

app.post('/api/moments/:id/finish', route((req) => {
  const records = store.getMoments();
  const r = records.find((m) => m.id === req.params.id);
  if (!r) throw new Error('moment not found');
  r.question = '';
  store.saveMoments(records);
  return r;
}));

// ---------- Processes 7–9: blog ----------
app.get('/api/blog', route(() => store.getBlog()));

app.post('/api/blog/options', route(async () => {
  const options = await blog.model6ExtractMomentOptions(store.getMoments(), store.getProfile().writingStyle);
  const b = { ...store.getBlog(), options, selectedMoments: options.map((o) => o.momentId) };
  store.saveBlog(b);
  return b;
}));

app.post('/api/blog/select', route((req) => {
  const b = store.getBlog();
  const valid = new Set(b.options.map((o) => o.momentId));
  const selected: string[] = (Array.isArray(req.body.selectedMoments) ? req.body.selectedMoments : []).map(String).filter((id: string) => valid.has(id));
  const next = { ...b, selectedMoments: selected };
  store.saveBlog(next);
  return next;
}));

app.post('/api/blog/generate', route(async () => {
  const b = store.getBlog();
  const records = store.getMoments();
  const order = new Map(records.map((r, i) => [r.id, i]));
  const selected = [...b.selectedMoments].sort((x, y) => (order.get(x) ?? 0) - (order.get(y) ?? 0));
  const markdown = await blog.model6GenerateBlog(records, store.getProfile().writingStyle, selected);
  const versions = [...b.versions, { markdown, revision: null, createdAt: Date.now() }];
  const next = { ...b, selectedMoments: selected, versions, current: versions.length - 1 };
  store.saveBlog(next);
  return next;
}));

app.post('/api/blog/revise', route(async (req) => {
  const b = store.getBlog();
  const current = blog.currentBlog(b);
  if (!current) throw new Error('Write the blog first.');
  const revision = String(req.body.revision ?? '');
  if (req.body.audio) saveBase64(AUDIO_DIR, `revision-${Date.now()}.webm`, req.body.audio); // revision_audio kept for reference
  const markdown = await blog.model6ModifyBlog(current, revision, b.selectedMoments);
  const versions = [...b.versions, { markdown, revision, createdAt: Date.now() }];
  const next = { ...b, versions, current: versions.length - 1 };
  store.saveBlog(next);
  return next;
}));

app.post('/api/blog/current', route((req) => {
  const b = store.getBlog();
  const i = Number(req.body.index);
  if (!b.versions[i]) throw new Error('No such version');
  const next = { ...b, current: i };
  store.saveBlog(next);
  return next;
}));

app.get('/api/travel-document', route((req, res) => {
  const html = blog.travelDocument();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.query.download) res.setHeader('Content-Disposition', 'attachment; filename="travel-document.html"');
  res.send(html);
}));

// ---------- static frontend (production) ----------
const dist = path.resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/data).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 5174);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
