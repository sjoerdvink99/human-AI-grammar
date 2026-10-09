// HTTP API: one endpoint per server-side transformation of the design.
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import { z } from 'zod';
import { ComposeRequestSchema } from '../shared/types.ts';
import { composeAugmentedPrompt, composeSearchQuery } from './tool1_compose.ts';
import { generateImage } from './model1_images.ts';
import { removeImageBackground } from './tool2_removeBackground.ts';
import { generateModel } from './model2_imageTo3d.ts';
import { search, download, thumbnail, CACHE_DIR } from './tool4_library.ts';
import { sanitizeSvg } from './svg.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

const route =
  <S extends z.ZodTypeAny>(schema: S, fn: (body: z.infer<S>) => Promise<unknown> | unknown) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
    try {
      res.json(await fn(parsed.data));
    } catch (e) {
      next(e);
    }
  };

const ImageSchema = z.object({ id: z.string().max(100), svg: z.string().min(10).max(200_000) });

// Process 2 — context-aware 3D object generation
app.post('/api/genai/compose', route(ComposeRequestSchema, (b) => ({ augmentedPrompt: composeAugmentedPrompt(b) })));
app.post(
  '/api/genai/image',
  route(z.object({ augmentedPrompt: z.string().min(1).max(2000), variant: z.number().int().min(0).max(3) }), (b) =>
    generateImage(b.augmentedPrompt, b.variant),
  ),
);
app.post('/api/genai/remove-background', route(ImageSchema, (img) => removeImageBackground({ id: img.id, svg: sanitizeSvg(img.svg) })));
app.post('/api/genai/model', route(ImageSchema, (img) => generateModel({ id: img.id, svg: sanitizeSvg(img.svg) })));

// Process 3 — context-aware 3D asset retrieval
app.post('/api/library/compose', route(ComposeRequestSchema, (b) => ({ searchQuery: composeSearchQuery(b) })));
app.post(
  '/api/library/search',
  route(z.object({ searchQuery: z.object({ text: z.string(), terms: z.array(z.string()).max(30), boosts: z.array(z.string()).max(30) }) }), async (b) => ({
    thumbnails: await search(b.searchQuery),
  })),
);
app.post('/api/library/download', route(z.object({ id: z.string().max(100) }), (b) => download(b.id)));
app.get('/api/library/thumbnail/:id', async (req, res, next) => {
  try {
    const t = await thumbnail(req.params.id);
    res.type(t.type).set('Cache-Control', 'public, max-age=86400').send(t.body);
  } catch (e) { next(e); }
});
app.use('/library-assets', express.static(CACHE_DIR, { fallthrough: false }));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
});

const port = Number(process.env.PORT ?? 5173);
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.resolve('dist')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
