import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { ROOT, IMAGE_DIR, load, save, newId, imageUrl, assertImageId } from './store.js';
import { PROJECTS } from './projects.js';
import { saveNormalized, saveDataUrl, renderSvgToImage, SAMPLE_SCENE, SEED_IDEAS } from './images.js';
import { extractChallenges, modifyProposal, evaluateProposal, suggestImprovements, assignNeeds } from './operations.js';
import { validateRegion, validateRatings, NEED_CATEGORIES, FEEDBACK_DIMENSIONS } from './schemas.js';

const app = express();
const upload = multer({ limits: { fileSize: 15 * 1024 * 1024 } });
app.use(express.json({ limit: '12mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/images', express.static(IMAGE_DIR));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(e.status || 500).json({ error: e.message });
});
const text = (v, max, name) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw Object.assign(new Error(`${name} is required`), { status: 400 });
  return s.slice(0, max);
};

// ---- seed community_ideas on first start ----
async function seed() {
  const db = load();
  if (db.ideas.length) return;
  for (const s of SEED_IDEAS) {
    const image_id = await renderSvgToImage(s.svg);
    db.ideas.push({
      id: newId(), title: s.title, description: s.description, author: s.author, author_id: `seed-${s.author}`,
      project_id: 'riverside-square', versions: [{ image_id, author: s.author, created_at: new Date().toISOString() }],
      likes: [], comments: [], created_at: new Date().toISOString(), seeded: true,
    });
  }
  save();
}

const publicIdea = (i, viewer) => ({
  ...i,
  image_url: imageUrl(i.versions.at(-1).image_id),
  versions: i.versions.map((v) => ({ ...v, url: imageUrl(v.image_id) })),
  like_count: i.likes.length,
  liked: viewer ? i.likes.includes(viewer) : false,
  likes: undefined,
});

// ---------------- Process 1 / 2 ----------------
app.get('/api/projects', (_req, res) => res.json({ projects: PROJECTS, feedback_dimensions: FEEDBACK_DIMENSIONS }));

// site_photo_1 (upload)
app.post('/api/photo', upload.single('photo'), wrap(async (req, res) => {
  if (!req.file) throw Object.assign(new Error('No photo uploaded'), { status: 400 });
  const id = await saveNormalized(req.file.buffer);
  res.json({ image_id: id, url: imageUrl(id) });
}));
app.post('/api/photo/sample', wrap(async (_req, res) => {
  const id = await renderSvgToImage(SAMPLE_SCENE());
  res.json({ image_id: id, url: imageUrl(id) });
}));

// [model extract]
app.post('/api/challenges', wrap(async (req, res) => {
  const project_brief = text(req.body.project_brief, 3000, 'project_brief');
  const site_photo_id = assertImageId(req.body.site_photo_id);
  res.json({ challenges: await extractChallenges({ project_brief, site_photo_id }) });
}));

// [model modify]~  (P1: site_photo + edit_region + edit_prompt; P2: proposal_n + revision_n)
app.post('/api/proposals', wrap(async (req, res) => {
  const project_brief = text(req.body.project_brief, 3000, 'project_brief');
  const base_image_id = assertImageId(req.body.base_image_id);
  const instruction = text(req.body.instruction, 600, 'instruction');
  const edit_region = validateRegion(req.body.edit_region);
  const challenge_ratings = validateRatings(req.body.challenge_ratings);
  const r = await modifyProposal({ project_brief, challenge_ratings, base_image_id, edit_region, instruction });
  res.json({ image_id: r.image_id, url: imageUrl(r.image_id), caption: r.caption });
}));

// [model evaluate]
app.post('/api/evaluate', wrap(async (req, res) => {
  const project_brief = text(req.body.project_brief, 3000, 'project_brief');
  const proposal_id = assertImageId(req.body.proposal_id);
  const challenge_ratings = validateRatings(req.body.challenge_ratings);
  res.json({ feedback_indicators: await evaluateProposal({ project_brief, challenge_ratings, proposal_id }) });
}));

// [model generate]~
app.post('/api/suggestions', wrap(async (req, res) => {
  const project_brief = text(req.body.project_brief, 3000, 'project_brief');
  const proposal_id = assertImageId(req.body.proposal_id);
  const challenge_ratings = validateRatings(req.body.challenge_ratings);
  const feedback_indicators = Array.isArray(req.body.feedback_indicators) ? req.body.feedback_indicators.slice(0, 4) : [];
  res.json({ improvement_suggestions: await suggestImprovements({ project_brief, challenge_ratings, proposal_id, feedback_indicators }) });
}));

// ---------------- Process 3: submission_1 ----------------
app.post('/api/submissions', wrap(async (req, res) => {
  const db = load();
  const image_id = assertImageId(req.body.proposal_id);
  const author = text(req.body.author, 40, 'author');
  const idea = {
    id: newId(),
    title: text(req.body.title, 80, 'title'),
    description: text(req.body.description, 600, 'description'),
    author, author_id: text(req.body.author_id, 40, 'author_id'),
    project_id: String(req.body.project_id || 'custom').slice(0, 40),
    caption: String(req.body.caption || '').slice(0, 200),
    challenge_ratings: validateRatings(req.body.challenge_ratings),
    feedback_indicators: Array.isArray(req.body.feedback_indicators) ? req.body.feedback_indicators.slice(0, 4) : [],
    versions: [{ image_id, author, created_at: new Date().toISOString() }],
    likes: [], comments: [], created_at: new Date().toISOString(),
  };
  db.ideas.push(idea);
  save();
  res.json({ submission: publicIdea(idea, idea.author_id) });
}));

// ---------------- Process 4: community_ideas + [model assign] ----------------
app.get('/api/ideas', (req, res) => {
  const db = load();
  res.json({ ideas: db.ideas.map((i) => publicIdea(i, req.query.viewer)), need_categories: NEED_CATEGORIES });
});

let clustering = null;
app.post('/api/ideas/cluster', wrap(async (req, res) => {
  const db = load();
  const key = db.ideas.map((i) => i.id).sort().join(',');
  if (db.clusters?.key !== key) {
    clustering ??= assignNeeds(db.ideas).finally(() => { clustering = null; });
    const map = await clustering;
    db.clusters = { key, map };
    save();
  }
  res.json({ assignments: db.clusters.map });
}));

app.get('/api/ideas/:id', (req, res) => {
  const idea = load().ideas.find((i) => i.id === req.params.id);
  if (!idea) return res.status(404).json({ error: 'Not found' });
  res.json({ idea: publicIdea(idea, req.query.viewer) });
});

// Process 5: reaction_1 (like toggle)
app.post('/api/ideas/:id/like', wrap(async (req, res) => {
  const db = load();
  const idea = db.ideas.find((i) => i.id === req.params.id);
  if (!idea) throw Object.assign(new Error('Not found'), { status: 404 });
  const viewer = text(req.body.viewer, 40, 'viewer');
  idea.likes = idea.likes.includes(viewer) ? idea.likes.filter((v) => v !== viewer) : [...idea.likes, viewer];
  save();
  res.json({ idea: publicIdea(idea, viewer) });
}));

// Process 6: comment_1
app.post('/api/ideas/:id/comments', wrap(async (req, res) => {
  const db = load();
  const idea = db.ideas.find((i) => i.id === req.params.id);
  if (!idea) throw Object.assign(new Error('Not found'), { status: 404 });
  idea.comments.push({ id: newId(), author: text(req.body.author, 40, 'author'), text: text(req.body.text, 1000, 'text'), created_at: new Date().toISOString() });
  save();
  res.json({ idea: publicIdea(idea, req.body.viewer) });
}));

// Process 7: selected_idea_1 → selected_idea_2 (human modify, new version kept)
app.post('/api/ideas/:id/versions', wrap(async (req, res) => {
  const db = load();
  const idea = db.ideas.find((i) => i.id === req.params.id);
  if (!idea) throw Object.assign(new Error('Not found'), { status: 404 });
  const image_id = await saveDataUrl(req.body.image);
  idea.versions.push({ image_id, author: text(req.body.author, 40, 'author'), note: String(req.body.note || '').slice(0, 200), created_at: new Date().toISOString() });
  save();
  res.json({ idea: publicIdea(idea, req.body.viewer) });
}));

const PORT = Number(process.env.PORT || 3000);
await seed();
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
