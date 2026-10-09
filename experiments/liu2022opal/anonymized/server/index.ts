import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandKeyword, generateImage, generateKeywords, embedTexts } from './models.ts';
import { buildLibrary, libraryStatus } from './styles.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));

const str = (v: unknown, max = 10_000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

const handle =
  (fn: (body: any) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body ?? {}));
    } catch (e: any) {
      const status = e?.status ?? 500;
      console.error(e?.message ?? e);
      res.status(status).json({ error: String(e?.message ?? e) });
    }
  };

const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });

// Process 1
app.post(
  '/api/keywords',
  handle(async (b) => {
    const source = str(b.source);
    if (!source) throw bad('source text is required');
    return generateKeywords(source);
  }),
);

// Processes 2, 3
app.post(
  '/api/expand',
  handle(async (b) => {
    const keyword = str(b.keyword, 200);
    if (!keyword || (b.kind !== 'subject' && b.kind !== 'tone')) throw bad('keyword and kind are required');
    return { items: await expandKeyword(keyword, b.kind) };
  }),
);

// model_3 generate (processes 4–7, 11–16)
app.post(
  '/api/image',
  handle(async (b) => {
    const input = str(b.input, 6000);
    const mode = b.mode === 'passage' ? 'passage' : 'prompt';
    if (!input) throw bad('input is required');
    return { svg: await generateImage(input, mode) };
  }),
);

// Process 8 (library) — built automatically on first request when missing
app.get(
  '/api/library',
  handle(async () => {
    const s = libraryStatus();
    if (!s.library && !s.building && !s.error) buildLibrary().catch(() => {});
    return libraryStatus();
  }),
);
app.post(
  '/api/library/rebuild',
  handle(async () => {
    buildLibrary().catch(() => {});
    return libraryStatus();
  }),
);

// model_2 translate (processes 9, 10)
app.post(
  '/api/embed',
  handle(async (b) => {
    const text = str(b.text, 1000);
    if (!text) throw bad('text is required');
    const [vector] = await embedTexts([text]);
    return { vector };
  }),
);

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
