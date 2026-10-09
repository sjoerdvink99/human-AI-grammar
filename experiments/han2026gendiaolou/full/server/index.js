import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  heritageKnowledge, heritageTaxonomy, SECTIONS, historicalScenes, THEMES, PRESETS,
  authenticityRules, DIAOLOU_RENDERING_URL,
} from './content.js';
import {
  selectSection, narrateSection, answerQuestion, matchCategories, expandPrompt,
  applyAuthenticityRules, composeSynthesisWorkflow,
} from './pipeline.js';
import { modifyImage } from './imageModel.js';
import { validateSceneSettings, validateText, ValidationError } from './validate.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAVED_DIR = path.join(ROOT, 'data', 'saved');
fs.mkdirSync(SAVED_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(ROOT, 'public')));

const route = fn => async (req, res) => {
  try { res.json(await fn(req.body || {}, req)); }
  catch (e) {
    const status = e instanceof ValidationError ? 400 : 502;
    console.error(`[${req.path}]`, e.message);
    res.status(status).json({ error: e.message });
  }
};

// Shared content (heritage_knowledge, heritage_taxonomy, historical_scenes, authenticity_rules, diaolou_rendering)
app.get('/api/content', (_req, res) => res.json({
  heritageKnowledge, heritageTaxonomy, sections: SECTIONS, historicalScenes, themes: THEMES, presets: PRESETS,
  authenticityRules, diaolouRendering: DIAOLOU_RENDERING_URL,
}));

// Process 1 — tool_1 select, then model_1 generate~
app.post('/api/section', route(({ section }) => selectSection(section)));
app.post('/api/narrate', route(async ({ section }) => {
  const { sectionContent, historicalScene } = selectSection(section);
  return { narration: await narrateSection(sectionContent, historicalScene) };
}));

// Process 2 — model_1 generate~
app.post('/api/ask', route(async ({ question }) => answerQuestion(validateText(question, 'Question', 500))));

// Process 3 — model_1 match, expand~, modify~
app.post('/api/scaffold/match', route(async ({ idea, sceneSettings }) => ({
  categoryDescriptions: await matchCategories(validateText(idea, 'Idea', 800), validateSceneSettings(sceneSettings)),
})));
app.post('/api/scaffold/expand', route(async ({ idea, sceneSettings, categoryIds }) => {
  const cats = heritageKnowledge.filter(k => (categoryIds || []).includes(k.id));
  return { draftPrompt: await expandPrompt(validateText(idea, 'Idea', 800), validateSceneSettings(sceneSettings), cats) };
}));
// Process 3 (draft_prompt → prompt_1) and Process 4 (prompt_2 → prompt_1)
app.post('/api/scaffold/constrain', route(async ({ prompt, sceneSettings, visitorEdited }) =>
  applyAuthenticityRules(validateText(prompt, 'Prompt', 1500), validateSceneSettings(sceneSettings), { visitorEdited: !!visitorEdited })));

// Process 3 — tool_2 compose, model_2 modify~ (one call per image so they appear as they finish)
app.post('/api/synthesis/compose', route(({ prompt, sceneSettings, confirmation }) =>
  composeSynthesisWorkflow(validateText(prompt, 'Prompt', 1500), validateSceneSettings(sceneSettings), confirmation)));
app.post('/api/synthesis/image', route(async ({ synthesisRequest, variant }) => {
  const v = Number(variant);
  if (!Number.isInteger(v) || v < 0 || v > 3) throw new ValidationError('variant must be 0–3');
  // Rebuild the request server-side from its validated inputs so the client cannot inject nodes.
  const r = synthesisRequest || {};
  const seedBase = Number.isFinite(r.seeds?.[0]) ? r.seeds[0] : undefined;
  const request = composeSynthesisWorkflow(validateText(r.prompt, 'Prompt', 1500), validateSceneSettings(r.sceneSettings), 'accepted', seedBase);
  return modifyImage(request, v);
}));

// Process 5 — save the selected image
app.get('/api/saved', (_req, res) => {
  const items = fs.readdirSync(SAVED_DIR).filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(fs.readFileSync(path.join(SAVED_DIR, f), 'utf8')))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  res.json(items);
});
app.post('/api/saved', route(({ svg, title, prompt, sceneSettings }) => {
  if (typeof svg !== 'string' || !svg.startsWith('<svg') || svg.length > 500000 || /<script|on\w+\s*=/i.test(svg)) {
    throw new ValidationError('Invalid image');
  }
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(path.join(SAVED_DIR, `${id}.svg`), svg);
  const meta = { id, url: `/saved/${id}.svg`, title: String(title || '').slice(0, 80), prompt: String(prompt || '').slice(0, 1500), sceneSettings, savedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(SAVED_DIR, `${id}.json`), JSON.stringify(meta, null, 2));
  return meta;
}));
app.use('/saved', express.static(SAVED_DIR, { setHeaders: res => res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'") }));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`Diaolou Heritage Studio on http://localhost:${PORT}`));
