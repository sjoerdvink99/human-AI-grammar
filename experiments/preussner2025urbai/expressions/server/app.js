// HTTP API. Each route is labelled with the design.json step it implements (P<process>.<step>).
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as defaultModel from './model.js';
import { normalizeImage, composite, renderOverlay, demoSitePhoto } from './image.js';
import {
  CHALLENGE_CATEGORIES, INDICATORS, INDICATOR_LEVELS, NEED_CATEGORIES, REACTIONS,
  validateRatings, validateRegion, validateSubmission,
} from './schemas.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FULL = { x: 0, y: 0, w: 1, h: 1 };

export const DEMO_BRIEF = `Hoekstraat corner: the municipality wants to turn the parking strip in front of the shops into a
place where neighbours like to spend time. Budget allows removing up to six parking spaces. Proposals should improve
greenery and safety for children walking to the nearby school, and must keep access for deliveries.`;

export async function ensureDemoProject(store) {
  if (store.db.projects.length) return;
  const { buffer, width, height } = await normalizeImage(await demoSitePhoto());
  store.db.projects.push({
    id: 'demo', title: 'Hoekstraat corner (demo)', brief: DEMO_BRIEF.replace(/\n/g, ' '),
    sitePhoto: store.writeImage(buffer, 'site'), width, height, createdAt: Date.now(),
  });
  store.save();
}

export function createApp(store, model = defaultModel) {
  const app = express();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
  app.use(express.json({ limit: '20mb' }));
  app.use(express.static(path.join(here, '..', 'public')));
  app.get('/images/:name', (req, res) => res.sendFile(store.imagePath(req.params.name)));

  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
    console.error(e);
    res.status(e.status ?? 500).json({ error: e.message });
  });
  const notFound = (what) => Object.assign(new Error(`${what} not found`), { status: 404 });
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
  const getSession = (id) => { const s = store.session(id); if (!s) throw notFound('session'); return s; };
  const getProposal = (s, v) => { const p = s.proposals.find((x) => x.version === Number(v)); if (!p) throw notFound('proposal'); return p; };

  app.get('/api/meta', (req, res) => res.json({
    CHALLENGE_CATEGORIES, INDICATORS, INDICATOR_LEVELS, NEED_CATEGORIES, REACTIONS,
  }));

  // ----- projects: project_brief_1 + site_photo_1 -----
  app.get('/api/projects', (req, res) => res.json(store.db.projects));
  app.post('/api/projects', upload.single('photo'), wrap(async (req, res) => {
    const title = String(req.body.title ?? '').trim();
    const brief = String(req.body.brief ?? '').trim();
    if (!title || !brief || !req.file) throw bad('title, brief and photo are required');
    const { buffer, width, height } = await normalizeImage(req.file.buffer);
    const project = { id: store.id(), title, brief, sitePhoto: store.writeImage(buffer, 'site'), width, height, createdAt: Date.now() };
    store.db.projects.push(project);
    store.save();
    res.json(project);
  }));

  // ----- design sessions (processes 1 and 2) -----
  app.post('/api/sessions', wrap(async (req, res) => {
    const project = store.project(req.body.projectId);
    if (!project) throw notFound('project');
    const session = {
      id: store.id(), projectId: project.id, challenges: null, challengeRatings: null,
      proposals: [], currentVersion: null, createdAt: Date.now(),
    };
    store.db.sessions.push(session);
    store.save();
    res.json(session);
  }));
  app.get('/api/sessions/:id', wrap(async (req, res) => res.json(getSession(req.params.id))));

  // P1.1 [model extract]: project_brief_1 + site_photo_1 -> challenges_1*
  app.post('/api/sessions/:id/challenges', wrap(async (req, res) => {
    const s = getSession(req.params.id);
    const project = store.project(s.projectId);
    s.challenges = await model.extractChallenges({ brief: project.brief, photoPath: store.imagePath(project.sitePhoto) });
    s.challengeRatings = null;
    store.save();
    res.json(s);
  }));

  // P1.2 [human evaluate]: challenges_1* -> challenge_ratings_1*
  app.put('/api/sessions/:id/ratings', wrap(async (req, res) => {
    const s = getSession(req.params.id);
    if (!s.challenges) throw bad('extract challenges first');
    s.challengeRatings = validateRatings(req.body.ratings, s.challenges);
    store.save();
    res.json(s);
  }));

  // P1.5 / P2.2 [model modify]~ : (site_photo_1 + edit_region_1 + edit_prompt_1) or (proposal_n + revision_1) -> proposal_n+1
  app.post('/api/sessions/:id/proposals', wrap(async (req, res) => {
    const s = getSession(req.params.id);
    const project = store.project(s.projectId);
    if (!s.challengeRatings) throw bad('rate the challenges first');
    let base; let region; let instruction; let kind;
    if (req.body.revision !== undefined) { // process 2
      instruction = String(req.body.revision).trim();
      const from = getProposal(s, req.body.baseVersion ?? s.currentVersion);
      base = { image: from.image, version: from.version };
      region = FULL; kind = 'revision';
    } else { // process 1
      instruction = String(req.body.editPrompt ?? '').trim();
      region = validateRegion(req.body.editRegion);
      base = { image: project.sitePhoto, version: null };
      kind = 'edit';
    }
    if (!instruction) throw bad('describe the change you want');
    const proposal = await generateProposal({ s, project, base, region, instruction, kind });
    s.proposals.push(proposal);
    s.currentVersion = proposal.version;
    store.save();
    res.json(s);
  }));

  async function generateProposal({ s, project, base, region, instruction, kind, version }) {
    const basePath = store.imagePath(base.image);
    const baseBuffer = store.readImage(base.image);
    const { svg, summary } = await model.modifyImage({
      brief: project.brief, ratings: s.challengeRatings, basePath,
      width: project.width, height: project.height, region, instruction,
      validateSvg: (x) => renderOverlay(x, project.width, project.height, region), // must rasterise
    });
    const png = await composite(baseBuffer, svg, region);
    return {
      version: version ?? (Math.max(0, ...s.proposals.map((p) => p.version)) + 1),
      kind, baseVersion: base.version, region, instruction, svg, summary,
      image: store.writeImage(png, 'proposal'), indicators: null, suggestions: null, createdAt: Date.now(),
    };
  }

  // Regenerate (the ~ on modify): same inputs, new output, replaces this version before review.
  app.post('/api/sessions/:id/proposals/:v/regenerate', wrap(async (req, res) => {
    const s = getSession(req.params.id);
    const project = store.project(s.projectId);
    const old = getProposal(s, req.params.v);
    const base = old.baseVersion == null
      ? { image: project.sitePhoto, version: null }
      : { image: getProposal(s, old.baseVersion).image, version: old.baseVersion };
    const fresh = await generateProposal({ s, project, base, region: old.region, instruction: old.instruction, kind: old.kind, version: old.version });
    s.proposals[s.proposals.indexOf(old)] = fresh;
    store.save();
    res.json(s);
  }));

  // P1.6 / P2.3 [model evaluate]: brief + ratings + proposal -> feedback_indicators*
  app.post('/api/sessions/:id/proposals/:v/evaluate', wrap(async (req, res) => {
    const s = getSession(req.params.id);
    const project = store.project(s.projectId);
    const p = getProposal(s, req.params.v);
    p.indicators = await model.evaluateProposal({ brief: project.brief, ratings: s.challengeRatings, proposalPath: store.imagePath(p.image) });
    p.suggestions = null;
    store.save();
    res.json(s);
  }));

  // P1.7 / P2.4 [model generate]~: + feedback_indicators -> improvement_suggestions*
  app.post('/api/sessions/:id/proposals/:v/suggestions', wrap(async (req, res) => {
    const s = getSession(req.params.id);
    const project = store.project(s.projectId);
    const p = getProposal(s, req.params.v);
    if (!p.indicators) throw bad('evaluate the proposal first');
    p.suggestions = await model.suggestImprovements({
      brief: project.brief, ratings: s.challengeRatings, proposalPath: store.imagePath(p.image), indicators: p.indicators,
    });
    store.save();
    res.json(s);
  }));

  // P2.5 [human select]: choose which proposal version to continue from (closes the loop)
  app.put('/api/sessions/:id/current', wrap(async (req, res) => {
    const s = getSession(req.params.id);
    s.currentVersion = getProposal(s, req.body.version).version;
    store.save();
    res.json(s);
  }));

  // ----- P3.1 [human specify]: proposal_1 -> submission_1 (record) -----
  app.post('/api/submissions', wrap(async (req, res) => {
    const s = getSession(req.body.sessionId);
    const p = getProposal(s, req.body.version ?? s.currentVersion);
    const fields = validateSubmission(req.body);
    const submission = {
      id: store.id(), projectId: s.projectId, sessionId: s.id, proposalVersion: p.version, ...fields,
      summary: p.summary, challengeRatings: s.challengeRatings, indicators: p.indicators,
      versions: [{ version: 1, image: p.image, author: fields.author, note: 'Original proposal', createdAt: Date.now() }],
      needCategories: [], reactions: {}, comments: [], createdAt: Date.now(),
    };
    store.db.submissions.push(submission);
    store.save();
    res.json(submission);
  }));

  // ----- process 4: community ideas -----
  const ideasOf = (projectId) => store.db.submissions.filter((x) => x.projectId === projectId);
  app.get('/api/projects/:id/ideas', wrap(async (req, res) => res.json(ideasOf(req.params.id))));

  // P4.1 [model assign]: submission_1 + community_ideas_1* -> need_categories_1*
  app.post('/api/submissions/:id/assign-needs', wrap(async (req, res) => {
    const sub = store.submission(req.params.id);
    if (!sub) throw notFound('submission');
    const ideas = ideasOf(sub.projectId).map((i) => ({ ...i, imagePath: store.imagePath(i.versions.at(-1).image) }));
    const assignments = await model.assignNeedCategories({ submission: sub, ideas });
    for (const [id, cats] of Object.entries(assignments)) store.submission(id).needCategories = cats;
    store.save();
    res.json(ideasOf(sub.projectId));
  }));

  // P5.1 [human evaluate]: selected_idea_1 -> reaction_1 (one per client, toggle)
  app.post('/api/submissions/:id/reactions', wrap(async (req, res) => {
    const sub = store.submission(req.params.id);
    if (!sub) throw notFound('idea');
    const { reaction, clientId } = req.body;
    if (!REACTIONS.includes(reaction)) throw bad(`reaction must be one of ${REACTIONS.join(', ')}`);
    if (!clientId) throw bad('clientId required');
    sub.reactions[clientId] = sub.reactions[clientId] === reaction ? undefined : reaction;
    if (!sub.reactions[clientId]) delete sub.reactions[clientId];
    store.save();
    res.json(sub);
  }));

  // P6.1 [human evaluate]: selected_idea_1 -> comment_1
  app.post('/api/submissions/:id/comments', wrap(async (req, res) => {
    const sub = store.submission(req.params.id);
    if (!sub) throw notFound('idea');
    const text = String(req.body.text ?? '').trim();
    if (!text) throw bad('comment is empty');
    sub.comments.push({ id: store.id(), author: String(req.body.author ?? '').trim().slice(0, 60) || 'Anonymous', text: text.slice(0, 1000), createdAt: Date.now() });
    store.save();
    res.json(sub);
  }));

  // P7.1 [human modify]: selected_idea_1 -> selected_idea_2 (drawn-on remix as a new version)
  app.post('/api/submissions/:id/versions', wrap(async (req, res) => {
    const sub = store.submission(req.params.id);
    if (!sub) throw notFound('idea');
    const m = String(req.body.imageData ?? '').match(/^data:image\/png;base64,(.+)$/);
    if (!m) throw bad('imageData must be a PNG data URL');
    const { buffer } = await normalizeImage(Buffer.from(m[1], 'base64'));
    sub.versions.push({
      version: sub.versions.length + 1, image: store.writeImage(buffer, 'remix'),
      author: String(req.body.author ?? '').trim().slice(0, 60) || 'Anonymous',
      note: String(req.body.note ?? '').trim().slice(0, 300), createdAt: Date.now(),
    });
    store.save();
    res.json(sub);
  }));

  return app;
}
