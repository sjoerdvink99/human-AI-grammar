// HTTP API: one endpoint per design transformation (see README "Design → code").
import express, { type Request, type Response } from 'express';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractContext } from './contextTool.ts';
import * as agents from './agents.ts';
import { generateImage, editImage, editPhoto } from './imageModels.ts';
import { describeSvg, describePhoto } from './vision.ts';
import type { Preferences } from '../shared/types.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PREFS_FILE = join(root, 'data', 'preferences.json');

const app = express();
app.use(express.json({ limit: '15mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (path: string, fn: Handler) =>
  app.post(path, async (req: Request, res: Response) => {
    try {
      res.json(await fn(req.body ?? {}));
    } catch (e) {
      console.error(path, e);
      res.status(500).json({ error: (e as Error).message });
    }
  });

const need = (v: unknown, name: string) => {
  if (v === undefined || v === null || v === '') throw new Error(`missing ${name}`);
  return v as any;
};

// tool_1 extract (processes 1, 5, 7)
route('/api/context/extract', async (b) => ({ context: await extractContext(b.sensors ?? {}) }));
// model_1 assign (processes 1, 5)
route('/api/context/assign', (b) =>
  agents.assignRelevance({ request: b.request, context: need(b.context, 'context'), photo_description: b.photo_description }),
);
// model_1 select (processes 1, 5, 7)
route('/api/context/select', (b) =>
  agents.selectContext({
    kind: b.kind ?? 'default',
    request: b.request,
    context: need(b.context, 'context'),
    standard_vector: b.standard_vector,
    vice_vector: b.vice_vector,
    photo_description: b.photo_description,
    preferences: b.preferences,
  }),
);
// model_2 generate (themes_1 / photo_suggestions_1 / future_themes_1)
route('/api/themes', async (b) => ({
  themes: await agents.generateThemes({
    kind: b.kind ?? 'default',
    request: b.request,
    selected_context: need(b.selected_context, 'selected_context'),
    alternate_context: b.alternate_context,
    photo_description: b.photo_description,
    preferences: b.preferences,
  }),
}));
// model_2 expand (process 2)
route('/api/topic/expand', async (b) => ({ topic_idea: await agents.expandTopic(need(b.topic, 'topic')) }));
// model_3 expand (processes 2, 3, 5, 7)
route('/api/ideation', async (b) => ({ text: await agents.artistExpand(b) }));
// model_4 translate → positive/negative prompts (process 2)
route('/api/prompts/diffusion', (b) =>
  agents.toDiffusionPrompts({ image_ideation: need(b.image_ideation, 'image_ideation'), paint_request: need(b.paint_request, 'paint_request') }),
);
// model_6 generate (process 2)
route('/api/image/generate', async (b) => ({
  image: await generateImage({ positive_prompt: need(b.positive_prompt, 'positive_prompt'), negative_prompt: b.negative_prompt ?? '' }),
}));
// model_8 translate (processes 2, 5)
route('/api/vision/describe', async (b) => ({
  text: b.photo ? await describePhoto(b.photo) : await describeSvg(need(b.svg, 'svg')),
}));
// model_4 select (processes 3, 5)
route('/api/edit/method', async (b) => ({
  editing_model: await agents.selectEditingMethod({ idea: need(b.idea, 'idea'), image_kind: b.image_kind ?? 'generated' }),
}));
// model_4 translate → edit prompt (processes 3, 5)
route('/api/edit/prompt', async (b) => ({
  edit_prompt: await agents.toEditPrompt({ idea: need(b.idea, 'idea'), method: need(b.editing_model, 'editing_model') }),
}));
// model_7 modify (processes 3, 5)
route('/api/image/edit', async (b) => ({
  image: b.photo
    ? await editPhoto({
        photo_data_url: b.photo,
        width: Number(b.width) || 768,
        height: Number(b.height) || 768,
        photo_description: b.photo_description ?? '',
        editing_model: need(b.editing_model, 'editing_model'),
        edit_prompt: need(b.edit_prompt, 'edit_prompt'),
      })
    : await editImage({ image: need(b.image, 'image'), editing_model: need(b.editing_model, 'editing_model'), edit_prompt: need(b.edit_prompt, 'edit_prompt') }),
}));
// model_3 generate → suggestions (process 4)
route('/api/advice', async (b) => ({
  suggestions: await agents.generateAdvice({
    image_svg: need(b.svg, 'svg'),
    image_caption: b.image_caption,
    advice_request: need(b.advice_request, 'advice_request'),
  }),
}));

// model_5 extract (process 6) + persistence of preferences_1
async function loadPrefs(): Promise<Preferences | null> {
  if (!existsSync(PREFS_FILE)) return null;
  return JSON.parse(await readFile(PREFS_FILE, 'utf8'));
}
route('/api/preferences/extract', async (b) => {
  const prefs = await agents.extractPreferences(need(b.conversation_history, 'conversation_history'), await loadPrefs());
  prefs.updated_at = new Date().toISOString();
  await mkdir(dirname(PREFS_FILE), { recursive: true });
  await writeFile(PREFS_FILE, JSON.stringify(prefs, null, 2));
  return { preferences: prefs };
});
app.get('/api/preferences', async (_req, res) => res.json({ preferences: await loadPrefs() }));
app.delete('/api/preferences', async (_req, res) => {
  if (existsSync(PREFS_FILE)) await writeFile(PREFS_FILE, 'null');
  res.json({ preferences: null });
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(join(root, 'dist')));
}

const port = Number(process.env.PORT) || 8787;
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
