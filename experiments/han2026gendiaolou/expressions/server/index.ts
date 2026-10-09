import express from 'express';
import { z } from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { heritageKnowledge, heritageTaxonomy } from '../shared/heritage';
import { historicalScenes } from '../shared/scenes';
import { authenticityRules, sceneSettingOptions, defaultSettings } from '../shared/rules';
import { diaolouRenderingSvg, DIAOLOU_ID } from '../shared/diaolou';
import {
  model1Answer, model1Expand, model1Match, model1Modify, model1Narrate,
  model2Modify, tool1SelectSection, tool2Compose,
} from './pipeline';
import type { SavedImage } from '../shared/types';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GALLERY = path.join(root, 'data', 'gallery.json');

const app = express();
app.use(express.json({ limit: '5mb' }));

const Settings = z.object({
  era: z.string(), season: z.string(), timeOfDay: z.string(),
  weather: z.string(), style: z.string(), viewpoint: z.string(),
});

const wrap =
  (fn: (req: express.Request) => Promise<unknown> | unknown) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      console.error(e);
      res.status(e instanceof z.ZodError ? 400 : 500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };

// Initial representations
app.get('/api/heritage', wrap(() => ({
  heritageKnowledge, heritageTaxonomy,
  historicalScenes: historicalScenes.map(({ id, title, year, svg }) => ({ id, title, year, svg })),
})));
app.get('/api/creation-context', wrap(() => ({
  authenticityRules, sceneSettingOptions, defaultSettings,
  diaolouRendering: { id: DIAOLOU_ID, svg: diaolouRenderingSvg() },
})));

// Process 1
app.post('/api/section/select', wrap((req) => tool1SelectSection(z.object({ sectionId: z.string() }).parse(req.body).sectionId)));
app.post('/api/section/narrate', wrap(async (req) => {
  const { sectionId } = z.object({ sectionId: z.string() }).parse(req.body);
  const { sectionContent, historicalScene } = tool1SelectSection(sectionId);
  return { narration: await model1Narrate(sectionContent, historicalScene) };
}));

// Process 2
app.post('/api/ask', wrap(async (req) => model1Answer(z.object({ question: z.string().min(2).max(1000) }).parse(req.body).question)));

// Process 3
app.post('/api/create/match', wrap(async (req) => {
  const b = z.object({ settings: Settings, idea: z.string().min(3).max(2000) }).parse(req.body);
  return { categoryDescriptions: await model1Match(b) };
}));
app.post('/api/create/expand', wrap(async (req) => {
  const b = z.object({
    settings: Settings, idea: z.string().min(3),
    categoryDescriptions: z.array(z.object({ category: z.string(), description: z.string() })),
  }).parse(req.body);
  return { draftPrompt: await model1Expand(b) };
}));
// Process 3 (draft_prompt_1 → prompt_1) and Process 4 (prompt_2 → prompt_1)
app.post('/api/create/modify', wrap(async (req) => {
  const b = z.object({ settings: Settings, draftPrompt: z.string().min(5).max(4000) }).parse(req.body);
  return model1Modify(b);
}));
app.post('/api/create/compose', wrap((req) => {
  const b = z.object({ settings: Settings, prompt: z.string().min(5), count: z.number().optional(), confirmed: z.literal(true) }).parse(req.body);
  return tool2Compose(b);
}));
app.post('/api/create/render', wrap(async (req) => {
  const b = z.object({
    prompt: z.string(), settings: Settings, rules: z.array(z.object({ id: z.string(), rule: z.string() })),
    renderingId: z.string(), count: z.number().int().min(1).max(4), seeds: z.array(z.number()),
    canvas: z.object({ width: z.number(), height: z.number() }),
  }).parse(req.body);
  return { images: await model2Modify(b) };
}));

// Process 5
async function readGallery(): Promise<SavedImage[]> {
  try {
    return JSON.parse(await fs.readFile(GALLERY, 'utf8'));
  } catch {
    return [];
  }
}
app.get('/api/gallery', wrap(readGallery));
app.post('/api/gallery', wrap(async (req) => {
  const b = z.object({
    id: z.string(), title: z.string(), caption: z.string(), svg: z.string().max(200_000), seed: z.number(),
    prompt: z.string(), settings: Settings,
  }).parse(req.body);
  const all = await readGallery();
  const saved: SavedImage = { ...b, savedAt: new Date().toISOString() };
  const next = [saved, ...all.filter((x) => x.id !== b.id)];
  await fs.mkdir(path.dirname(GALLERY), { recursive: true });
  await fs.writeFile(GALLERY, JSON.stringify(next, null, 2));
  return saved;
}));
app.delete('/api/gallery/:id', wrap(async (req) => {
  const next = (await readGallery()).filter((x) => x.id !== req.params.id);
  await fs.writeFile(GALLERY, JSON.stringify(next, null, 2));
  return { ok: true };
}));

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`Diaolou Studio API on http://localhost:${port}`));
