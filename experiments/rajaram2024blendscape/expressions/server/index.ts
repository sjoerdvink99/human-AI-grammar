import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import {
  expandPrompt,
  fillBackground,
  generateEnvironment,
  modifyImage,
  inpaintRegion,
  extractForeground,
} from './prompts.ts';
import { listHistory, saveDesign, imagesDir } from './history.ts';

const app = express();
app.use(express.json({ limit: '40mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (p: string, fn: Handler) =>
  app.post(p, async (req, res) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(p, e);
      res.status(500).json({ error: (e as Error).message });
    }
  });

// model_1 expand
route('/api/model/expand', (b) => expandPrompt(b));
// model_2 modify (P1)
route('/api/model/fill-background', async (b) => ({ svg: await fillBackground(b.image, b.width, b.height) }));
// model_2 generate (P2)
route('/api/model/generate', async (b) => ({ svg: await generateEnvironment(b.image, b.prompt, b.width, b.height) }));
// model_3 modify (P3, P4)
route('/api/model/modify', async (b) => ({ svg: await modifyImage(b.image, b.prompt, Number(b.strength ?? 0.5), b.width, b.height) }));
// model_4 modify (P5)
route('/api/model/inpaint', async (b) => ({ svg: await inpaintRegion(b.image, b.region, b.instruction) }));
// model_5 extract
route('/api/model/foreground', async (b) => ({ objects: await extractForeground(b.image, b.width, b.height) }));

// scene_history (P2 last compose, P7)
app.get('/api/history', async (_req, res) => res.json(await listHistory()));
route('/api/history', (b) => saveDesign(b));
app.use('/api/history/images', express.static(imagesDir));

const dist = path.resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
