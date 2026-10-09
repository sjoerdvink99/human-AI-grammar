// HTTP API: one endpoint per model step of process 1.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  askQuestion,
  composeSceneSpec,
  expandSkyboxPrompt,
  expandSoundPrompt,
  generateSkybox,
  generateSoundscape,
  selectCompanion,
} from './models.ts';
import { QUESTION_KINDS, SceneSpecSchema, SoundPromptSchema } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

const text = z.string().trim().min(1).max(2000);

function route<S extends z.ZodType>(url: string, schema: S, handler: (body: z.infer<S>) => Promise<unknown>) {
  app.post(url, async (req, res) => {
    const body = schema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      return;
    }
    try {
      res.json(await handler(body.data));
    } catch (e) {
      console.error(url, e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });
}

// [model_1 generate]~ ×3
route(
  '/api/model1/question',
  z.object({
    kind: z.enum(QUESTION_KINDS),
    support_need: text,
    environment_preference: text.optional(),
    sound_preference: text.optional(),
  }),
  async (b) => ({ question: await askQuestion(b) }),
);

// [model_1 compose]~
route(
  '/api/model1/compose',
  z.object({ support_need: text, environment_preference: text, sound_preference: text, companion_preference: text }),
  async (b) => ({ scene_spec: await composeSceneSpec(b) }),
);

// [model_2 expand]~
route('/api/model2/skybox-prompt', z.object({ scene_spec: SceneSpecSchema }), async (b) => ({
  skybox_prompt: await expandSkyboxPrompt(b.scene_spec),
}));

// [model_3 expand]~
route('/api/model3/sound-prompt', z.object({ scene_spec: SceneSpecSchema, skybox_prompt: text }), async (b) => ({
  sound_prompt: await expandSoundPrompt(b.scene_spec, b.skybox_prompt),
}));

// [model_4 select]
route(
  '/api/model4/companion',
  z.object({ scene_spec: SceneSpecSchema, skybox_prompt: text, sound_prompt: SoundPromptSchema }),
  async (b) => ({ companion_choice: await selectCompanion(b.scene_spec, b.skybox_prompt, b.sound_prompt) }),
);

// [model_5 generate]~
route('/api/model5/skybox', z.object({ skybox_prompt: text }), async (b) => ({
  svg: await generateSkybox(b.skybox_prompt),
}));

// [model_6 generate]~
route('/api/model6/soundscape', z.object({ sound_prompt: SoundPromptSchema }), async (b) => ({
  soundscape: await generateSoundscape(b.sound_prompt),
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`sanctuary server on http://localhost:${port}`));
