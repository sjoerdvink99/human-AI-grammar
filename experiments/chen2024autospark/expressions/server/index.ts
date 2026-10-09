// HTTP API. Each route implements one or more consecutive transformations of a design process.
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import type { ComparisonMode, DesignFeature, GeneratedImage, Session, ThinkingMap } from '../shared/types.ts';
import * as M from './models.ts';
import { allImages, embeddings, findImage, getSession, MEDIA_DIR, readSvg, save, seedSession, setSession } from './store.ts';
import * as T from './tools.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/media', express.static(MEDIA_DIR));

type Handler = (req: Request, s: Session) => Promise<unknown> | unknown;
const route = (method: 'get' | 'post', path: string, h: Handler) =>
  app[method](path, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const s = getSession();
      const out = await h(req, s);
      save();
      res.json(out ?? s);
    } catch (e) {
      next(e);
    }
  });

const setMap = (s: Session, map: ThinkingMap) => {
  if (s.thinkingMap) s.thinkingMapHistory.push(s.thinkingMap);
  s.thinkingMap = map;
};
const requireMap = (s: Session) => {
  if (!s.thinkingMap) throw new Error('Start a thinking map first');
  return s.thinkingMap;
};
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

route('get', '/api/session', () => undefined);
route('post', '/api/reset', () => { setSession(seedSession()); return getSession(); });

// ---------------- Process 1: Kansei words → semantic network ----------------
// model_1 extract → tool_1 select → model_1 modify~
route('post', '/api/p1/mine', async (req, s) => {
  const { minCount = 1, topN = 80 } = req.body ?? {};
  const perReview = await M.model1Extract(s.feedback);
  s.kansei.kanseiWords1 = T.tool1Aggregate(perReview);
  s.kansei.kanseiWords2 = T.tool1SelectFrequent(s.kansei.kanseiWords1, Number(minCount), Number(topN));
  s.kansei.kanseiWords3 = (await M.model1Modify(s.kansei.kanseiWords2)).map((w) => ({ ...w, kept: true }));
  s.kansei.kanseiWords4 = [];
});
// re-run tool_1 select with a new threshold and model_1 modify~ (regeneration)
route('post', '/api/p1/refine', async (req, s) => {
  const { minCount = 1, topN = 80 } = req.body ?? {};
  if (!s.kansei.kanseiWords1.length) throw new Error('Mine Kansei words first');
  s.kansei.kanseiWords2 = T.tool1SelectFrequent(s.kansei.kanseiWords1, Number(minCount), Number(topN));
  s.kansei.kanseiWords3 = (await M.model1Modify(s.kansei.kanseiWords2)).map((w) => ({ ...w, kept: true }));
});
// human select → tool_1 compose
route('post', '/api/p1/network', (req, s) => {
  const kept = new Set<string>(req.body?.kept ?? []);
  s.kansei.kanseiWords4 = s.kansei.kanseiWords3.filter((w) => kept.has(w.word)).map((w) => ({ ...w, kept: true }));
  if (s.kansei.kanseiWords4.length < 2) throw new Error('Keep at least two Kansei words');
  s.semanticNetwork = T.tool1ComposeNetwork(s.kansei.kanseiWords4, s.feedback, s.carImages.map((c) => c.id));
});

// ---------------- Process 2: thinking map expansion (loop) ----------------
async function expand(s: Session, nodeId: string) {
  const map = requireMap(s);
  const net = s.semanticNetwork;
  if (!net) throw new Error('Build the semantic network first');
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node || (node.type !== 'word' && node.type !== 'root')) throw new Error('Select a word node to expand');
  s.focusWord = nodeId; // focus_word (selection)
  // model_2 translate: focus word (and network words, cached) → embeddings
  const vecs = await M.model2Embed([node.label, ...net.words.map((w) => w.word)]);
  const focusVec = vecs[node.label.toLowerCase().trim()];
  const netVecs = Object.fromEntries(net.words.map((w) => [w.word, vecs[w.word]]));
  const existing = map.nodes.filter((n) => n.type === 'word' || n.type === 'root').map((n) => n.label);
  // tool_1 match → related_words
  const related = T.tool1MatchWords(focusVec, netVecs, new Set(existing), 8);
  // model_3 expand~ → suggested_words
  const path = T.pathTo(map, nodeId).map((n) => n.label);
  const suggested = await M.model3Expand(node.label, path, related, existing);
  s.lastExpansion = { focus: node.label, related, suggested };
  // tool_2 compose → thinking_map_2
  const round = Math.max(0, ...map.nodes.map((n) => n.round ?? 0)) + 1;
  setMap(s, T.tool2AddWords(map, nodeId, suggested, round));
}
// kansei_word (instruction) → tool_2 compose → (continues automatically through the first expansion)
route('post', '/api/p2/start', async (req, s) => {
  const word = String(req.body?.kanseiWord ?? '').trim();
  if (!word) throw new Error('Enter a Kansei word');
  s.thinkingMapHistory = [];
  s.thinkingMap = null;
  setMap(s, T.tool2InitMap(word));
  s.kanseiPath = []; s.kanseiPathNode = null; s.recommendedImages = []; s.candidateFeatures = [];
  await expand(s, 'root');
});
// human select (loop back): pick a node as the new focus word and expand it
route('post', '/api/p2/expand', async (req, s) => { await expand(s, String(req.body?.nodeId)); });

// ---------------- Process 3: Kansei path → references → features ----------------
// human select (kansei_path) → tool_1 match → tool_2 compose
route('post', '/api/p3/recommend', (req, s) => {
  const map = requireMap(s);
  const net = s.semanticNetwork;
  if (!net) throw new Error('Build the semantic network first');
  const nodeId = String(req.body?.nodeId);
  const path = T.pathTo(map, nodeId).filter((n) => n.type === 'word' || n.type === 'root');
  if (!path.length) throw new Error('Select a word node');
  s.kanseiPath = path.map((n) => n.label);
  s.kanseiPathNode = path[path.length - 1].id;
  const vecs: Record<string, number[]> = {};
  for (const w of [...s.kanseiPath, ...net.words.map((x) => x.word)]) { const v = embeddings.get(`word:${w}`); if (v) vecs[w] = v; }
  s.recommendedImages = T.tool1MatchImages(s.kanseiPath, net, vecs, 6);
  const names = Object.fromEntries(s.carImages.map((c) => [c.id, c.name]));
  setMap(s, T.tool2AddImages(map, s.kanseiPathNode, s.recommendedImages.map((r) => r.imageId), names));
});
// human select (chosen_references) → model_4 extract~ → tool_2 compose
route('post', '/api/p3/extract', async (req, s) => {
  const ids: string[] = req.body?.imageIds ?? [];
  if (!ids.length) throw new Error('Choose at least one reference image');
  const results = await Promise.all(ids.map((id) => M.model4ExtractFeatures(findImage(id), s.kanseiPath)));
  const feats: DesignFeature[] = results.flat().map((f) => ({ ...f, id: newId('feat') }));
  s.features = [...s.features.filter((f) => !ids.includes(f.imageId)), ...feats];
  setMap(s, T.tool2AddFeatures(requireMap(s), feats, 'image'));
});
// human select (selected_features) → human modify → candidate_features
route('post', '/api/p3/candidates', (req, s) => {
  const feats: DesignFeature[] = (req.body?.features ?? []).map((f: DesignFeature) => ({
    id: String(f.id), imageId: String(f.imageId), component: String(f.component).slice(0, 40), description: String(f.description).slice(0, 300), kansei: String(f.kansei ?? '').slice(0, 60),
  }));
  s.candidateFeatures = feats;
  setMap(s, T.tool2MarkFeatures(requireMap(s), [...feats.map((f) => f.id), ...s.importedFeatureSelection]));
});

// ---------------- Process 4: prompt → generated concepts ----------------
route('post', '/api/p4/suggest-prompt', async (_req, s) => {
  if (!s.candidateFeatures.length) throw new Error('Confirm candidate features first');
  s.suggestedPrompt = await M.model3ComposePrompt(s.candidateFeatures, s.kanseiPath);
});
// human modify (prompt) → model_5 generate~ (also the P7 loop: prompt_2 → generate)
route('post', '/api/p4/generate', async (req, s) => {
  const prompt = String(req.body?.prompt ?? '').trim();
  if (prompt.length < 5) throw new Error('Write a prompt first');
  const n = Math.min(4, Math.max(1, Number(req.body?.n ?? 3)));
  s.promptHistory.push(prompt);
  const round = s.promptHistory.length;
  const svgs = await M.model5Generate(prompt, n);
  const imgs: GeneratedImage[] = svgs.map((svg, i) => {
    const id = `gen${round}_${i + 1}_${Date.now().toString(36)}`;
    writeFileSync(join(MEDIA_DIR, `${id}.svg`), svg);
    return { id, name: `Concept ${round}.${i + 1}`, src: `/media/${id}.svg`, kind: 'generated', prompt, round };
  });
  s.generatedImages.push(...imgs);
});
// human select (chosen_image) → tool_2 compose
route('post', '/api/p4/choose', (req, s) => {
  const img = findImage(String(req.body?.imageId));
  setMap(s, T.tool2AddGenerated(requireMap(s), img.id, img.name, s.candidateFeatures.map((f) => f.id)));
});

// ---------------- Process 5: imported references ----------------
const upload = multer({ dest: join(MEDIA_DIR, 'tmp'), limits: { fileSize: 8 * 1024 * 1024 } });
app.post('/api/p5/upload', upload.array('images', 12), (req, res, next) => {
  try {
    const s = getSession();
    const files = (req.files as Express.Multer.File[]) ?? [];
    const added = files.flatMap((f) => {
      const ext = extname(f.originalname).toLowerCase();
      if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) return [];
      const id = newId('up');
      const dest = join(MEDIA_DIR, `${id}${ext}`);
      if (ext === '.svg') {
        const raw = readFileSync(f.path, 'utf8');
        writeFileSync(dest, M.sanitizeSvg(raw));
      } else renameSync(f.path, dest);
      return [{ id, name: f.originalname.replace(/\.[^.]+$/, '').slice(0, 40), src: `/media/${id}${ext}`, kind: 'uploaded' as const }];
    });
    s.uploadedImages.push(...added);
    setMap(s, T.tool2AddImported(requireMap(s), added)); // tool_2 compose → thinking_map_6
    save();
    res.json(s);
  } catch (e) { next(e); }
});
// human select (imported_reference) → model_4 extract~ → tool_2 compose
route('post', '/api/p5/extract', async (req, s) => {
  const img = findImage(String(req.body?.imageId));
  const feats = (await M.model4ExtractFeatures(img, s.kanseiPath)).map((f) => ({ ...f, id: newId('feat') }));
  s.features = [...s.features.filter((f) => f.imageId !== img.id), ...feats];
  setMap(s, T.tool2AddFeatures(requireMap(s), feats, 'imported'));
});
// human select (imported_feature_selection)
route('post', '/api/p5/select', (req, s) => {
  s.importedFeatureSelection = (req.body?.featureIds ?? []).map(String);
  setMap(s, T.tool2MarkFeatures(requireMap(s), [...s.candidateFeatures.map((f) => f.id), ...s.importedFeatureSelection]));
});

// ---------------- Process 6: compare recommended vs generated ----------------
// human specify (comparison_mode) → model_6 translate → tool_3 translate
route('post', '/api/p6/layout', async (req, s) => {
  const mode = String(req.body?.mode) as ComparisonMode;
  if (!['similarity', 'style', 'feeling'].includes(mode)) throw new Error('Unknown comparison mode');
  const items = [
    ...s.recommendedImages.map((r) => ({ img: findImage(r.imageId), group: 'recommended' as const })),
    ...s.generatedImages.map((g) => ({ img: g, group: 'generated' as const })),
  ];
  if (!items.length) throw new Error('No recommended or generated images yet');
  const vecs = await M.model6EmbedImages(items.map((it) => ({ key: `image:${it.img.id}`, img: it.img })));
  return { mode, ...T.tool3Layout(mode, items.map((it) => ({ id: it.img.id, group: it.group, vec: vecs[`image:${it.img.id}`] }))) };
});

// ---------------- Process 7: keyword relevance heatmap ----------------
// human select (inspected_design + keyword) → tool_4 decompose → model_6 translate → tool_4 evaluate → tool_4 translate
route('post', '/api/p7/heatmap', async (req) => {
  const img = findImage(String(req.body?.imageId));
  const keyword = String(req.body?.keyword ?? '').trim();
  if (!keyword) throw new Error('Select a keyword from the prompt');
  const svg = readSvg(img);
  if (!svg) throw new Error('Heatmaps are available for SVG designs only');
  const masked = T.tool4Decompose(svg);
  const vecs = await M.model6EmbedImages([
    { key: `image:${img.id}`, svg },
    ...masked.map((m) => ({ key: `masked:${img.id}:${m.cell}`, svg: m.svg })),
  ], `Image 0 is the full design. Images 1-${masked.length} are the same design, each with one grey rectangle (the last element of the SVG) occluding a different region. Rate only what remains visible, so the differences between the ratings reflect which part of the design is hidden.`, masked.length + 1);
  const kw = await M.model6EmbedText(keyword);
  const relevance = T.tool4Evaluate(vecs[`image:${img.id}`], masked.map((m) => vecs[`masked:${img.id}:${m.cell}`]), kw);
  return { imageId: img.id, keyword, grid: T.GRID, relevance, heatmapSvg: T.tool4Heatmap(svg, relevance), maskedSvgs: masked.map((m) => m.svg) };
});

app.get('/api/images', (_req, res) => res.json(allImages()));

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(400).json({ error: err.message });
});

const dist = resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|media).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`Kansei studio API on http://localhost:${PORT}`));
