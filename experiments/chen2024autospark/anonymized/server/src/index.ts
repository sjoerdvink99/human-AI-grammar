// HTTP API. Each route implements one transformation of the design (see README "Design → code").
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Aspect, ImageSource, LibraryItem, MindNode, Workspace } from '../../shared/types.ts';
import { ASPECTS } from '../../shared/types.ts';
import { seedLibrary } from './seed.ts';
import * as steps from './steps.ts';
import * as tools from './tools.ts';

const DATA = path.resolve(process.env.DATA_DIR || 'data');
const IMAGES = path.join(DATA, 'images');
const TMP = path.join(IMAGES, 'tmp');
const WS_FILE = path.join(DATA, 'workspace.json');
fs.mkdirSync(TMP, { recursive: true });

function loadLibrary(): LibraryItem[] {
  const f = path.join(DATA, 'library.json');
  if (!fs.existsSync(f)) return seedLibrary(DATA);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

function freshWorkspace(): Workspace {
  return {
    library: { items: loadLibrary(), keywords: [], keywordStage: 0, selectedKeywords: [], conceptGraph: null },
    brief: '',
    mindMap: { version: 0, nodes: [] },
    recipe: [],
    promptDraft: '',
    prompt: '',
    rounds: [],
  };
}

function readWorkspace(): Workspace {
  if (!fs.existsSync(WS_FILE)) return freshWorkspace();
  return JSON.parse(fs.readFileSync(WS_FILE, 'utf8'));
}

/** Maps an /images/... URL to a file inside data/images, refusing anything outside it. */
function imageFile(url: string): string {
  const rel = decodeURIComponent(url.replace(/^\/images\//, ''));
  const file = path.resolve(IMAGES, rel);
  if (!file.startsWith(IMAGES + path.sep) || !fs.existsSync(file)) throw new Error(`unknown image ${url}`);
  return file;
}

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use('/images', express.static(IMAGES));

const route = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
};

// ---------------------------------------------------------------- workspace persistence
app.get('/api/workspace', route(async () => readWorkspace()));
app.put('/api/workspace', route(async (req) => {
  fs.writeFileSync(WS_FILE, JSON.stringify(req.body));
  return { ok: true };
}));
app.post('/api/workspace/reset', route(async () => {
  const ws = freshWorkspace();
  fs.writeFileSync(WS_FILE, JSON.stringify(ws));
  return ws;
}));
app.post('/api/library/import', route(async (req) => {
  // Optional: replace the library with user records [{title, description, creator?, year?, medium?, imageDataUrl}]
  const recs = req.body.records as { title: string; description: string; creator?: string; year?: number; medium?: string; imageDataUrl: string }[];
  const items: LibraryItem[] = recs.map((r, i) => {
    const m = r.imageDataUrl.match(/^data:image\/(png|jpeg|jpg|svg\+xml|webp);base64,(.+)$/);
    if (!m) throw new Error(`record ${i}: imageDataUrl must be a base64 data URL`);
    const ext = m[1] === 'svg+xml' ? 'svg' : m[1];
    const id = `lib-u${i + 1}-${crypto.randomBytes(3).toString('hex')}`;
    fs.writeFileSync(path.join(IMAGES, `${id}.${ext}`), Buffer.from(m[2], 'base64'));
    return { id, title: r.title, description: r.description, creator: r.creator ?? '', year: r.year ?? 0, medium: r.medium ?? '', image: `/images/${id}.${ext}` };
  });
  fs.writeFileSync(path.join(DATA, 'library.json'), JSON.stringify(items, null, 2));
  return items;
}));

// ---------------------------------------------------------------- P1 library → concept graph
app.post('/api/p1/extract', route(async (req) => {
  const items = req.body.items as LibraryItem[];
  return tools.groupRawKeywords(await steps.extractKeywords(items)); // r3_1
}));
app.post('/api/p1/select', route(async (req) => tools.selectKeywords(req.body.keywords))); // r3_2
app.post('/api/p1/normalize', route(async (req) => steps.normalizeKeywords(req.body.keywords))); // r3_3
app.post('/api/p1/compose', route(async (req) => tools.composeConceptGraph(req.body.keywords, req.body.items))); // r4_1

// ---------------------------------------------------------------- P2 mind-map expansion
app.post('/api/p2/translate', route(async (req) => ({ vector: await steps.translateToConceptVector(req.body.text, req.body.concepts) }))); // r8
app.post('/api/p2/match', route(async (req) => ({ concepts: tools.matchConcepts(req.body.graph, req.body.vector, 6, req.body.exclude ?? []) }))); // r9
app.post('/api/p2/expand', route(async (req) => ({ ideas: await steps.expandIdeas(req.body) }))); // r10

// ---------------------------------------------------------------- P3 retrieval of library images
app.post('/api/p3/match-images', route(async (req) => {
  const { graph, items, nodes, exclude } = req.body as { graph: Workspace['library']['conceptGraph']; items: LibraryItem[]; nodes: MindNode[]; exclude: string[] };
  if (!graph) throw new Error('build the concept graph first (Library tab)');
  return { items: tools.matchImages(graph, items, nodes, 6, exclude) }; // r12
}));

// ---------------------------------------------------------------- P3 / P5 attribute extraction
app.post('/api/attributes', route(async (req) => {
  const urls = req.body.images as string[];
  const pngs = await Promise.all(urls.map((u) => tools.rasterize(imageFile(u), TMP)));
  return { attributes: await steps.extractAttributes(pngs) }; // r14 / r23
}));

// ---------------------------------------------------------------- P4 prompt + generation
app.post('/api/p4/compose-prompt', route(async (req) => ({ prompt: await steps.composePrompt(req.body) }))); // r17
app.post('/api/generate', route(async (req) => {
  const prompt = String(req.body.prompt ?? '').trim();
  if (!prompt) throw new Error('prompt is empty');
  const n = Math.min(4, Math.max(1, Number(req.body.n) || 3));
  const results = await Promise.allSettled(Array.from({ length: n }, (_, i) => steps.generateImage(prompt, i)));
  const urls: string[] = [];
  for (const r of results)
    if (r.status === 'fulfilled') {
      const name = `gen-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.svg`;
      fs.writeFileSync(path.join(IMAGES, name), r.value);
      urls.push(`/images/${name}`);
    }
  if (!urls.length) throw new Error(`generation failed: ${(results[0] as PromiseRejectedResult).reason?.message}`);
  return { images: urls, failed: n - urls.length }; // r19
}));

// ---------------------------------------------------------------- P5 uploads (r21)
const upload = multer({ dest: TMP, limits: { fileSize: 10 * 1024 * 1024 } });
app.post('/api/upload', upload.array('files', 12), route(async (req) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  const urls: string[] = [];
  for (const f of files) {
    const name = `up-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.png`;
    await (await import('sharp')).default(f.path).resize(800, 800, { fit: 'inside' }).png().toFile(path.join(IMAGES, name));
    fs.unlinkSync(f.path);
    urls.push(`/images/${name}`);
  }
  return { images: urls };
}));

// ---------------------------------------------------------------- P6 image space
const embedCache = new Map<string, number[]>();
app.post('/api/p6/space', route(async (req) => {
  const aspect = req.body.aspect as Aspect | 'overall';
  if (aspect !== 'overall' && !ASPECTS.includes(aspect)) throw new Error('unknown aspect'); // r25 is categorical
  const images = req.body.images as { image: string; source: ImageSource }[];
  if (images.length < 2) throw new Error('need at least two images (retrieve or generate some first)');
  const missing = images.filter((i) => !embedCache.has(`${aspect}|${i.image}`));
  if (missing.length) {
    const pngs = await Promise.all(missing.map((m) => tools.rasterize(imageFile(m.image), TMP)));
    const out = await steps.embed({ aspect, imagePaths: pngs }); // r26
    missing.forEach((m, i) => embedCache.set(`${aspect}|${m.image}`, out.images[i]));
  }
  const vectors = images.map((i) => embedCache.get(`${aspect}|${i.image}`)!);
  const pos = tools.projectPCA(vectors); // r27
  return { points: images.map((im, i) => ({ ...im, ...pos[i] })), dimensions: steps.DIMENSIONS[aspect] };
}));

// ---------------------------------------------------------------- P7 prompt–image attribution
app.post('/api/p7/attribution', route(async (req) => {
  const { image, phrase } = req.body as { image: string; phrase: string };
  if (!phrase?.trim()) throw new Error('select a phrase in the prompt first');
  const grid = 3;
  const { files, urls } = await tools.decomposePatches(imageFile(image), TMP, grid); // r31
  const out = await steps.embed({ aspect: 'overall', imagePaths: files, texts: [phrase] }); // r32
  const scores = tools.patchPhraseScores(out.images, out.texts[0]); // r33
  return { grid, patches: urls, scores, heat: tools.scoresToHeatmap(scores) }; // r34
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT) || 3107;
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
