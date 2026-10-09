import express from 'express';
import path from 'node:path';
import { z } from 'zod';
import * as S from './steps.js';

const app = express();
app.use(express.json({ limit: '5mb' }));

function route<I>(url: string, schema: z.ZodType<I>, fn: (i: I) => Promise<unknown>) {
  app.post(url, async (req, res) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid input: ' + parsed.error.message });
    const t0 = Date.now();
    try {
      const out = await fn(parsed.data);
      console.log(`${url} ok in ${Date.now() - t0} ms`);
      res.json(out);
    } catch (e) {
      console.error(`${url} failed:`, e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });
}

// process 1
route('/api/dream-scene', S.ModifyNightmareIn, S.modifyNightmareToScene);
route('/api/dream-elements', S.ExtractElementsIn, S.extractDreamElements);
// process 2
route('/api/positive-suggestions', S.SuggestIn, S.generatePositiveSuggestions);
route('/api/reprocessed-ending', S.EndingIn, S.generateReprocessedEnding);
route('/api/image-prompt', S.ImagePromptIn, S.expandImagePrompt);
route('/api/dream-images', S.DreamImagesIn, S.generateDreamImages);
// process 3
route('/api/image-prompt/modify', S.ModifyPromptIn, S.modifyImagePrompt);
// process 4
route('/api/meditation', S.MeditationIn, S.generateMeditation);
// process 5
route('/api/scene-segments', S.DecomposeIn, S.decomposeMeditation);
route('/api/book-image-prompts', S.BookPromptsIn, S.expandBookPrompts);
route('/api/book-images', S.BookImagesIn, S.generateBookImages);

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
const server = app.listen(port, () => console.log(`server on http://localhost:${port}`));
// Image batches (several CLI calls in parallel, with one retry each) can exceed Node's 5-minute default.
server.requestTimeout = 15 * 60_000;
server.headersTimeout = 15 * 60_000 + 1000;
