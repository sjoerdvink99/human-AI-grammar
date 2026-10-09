import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { callModel } from './model.js';
import * as P from './prompts.js';
import { ASSETS } from '../shared/assets.js';
import {
  ALL_ASSET_IDS, extractObjectParameters, keywordMatch, selectAddActions, validateActionOps, validateAssetLabel,
  validateAssetQuery, validateSuggestions,
} from '../shared/tools.js';
import type { ActionSet, AddOp, AssetLabel, Scene, Suggestion } from '../shared/types.js';

const DATA = path.resolve('data');
const THUMBS = path.join(DATA, 'thumbnails');
const VIEWS = path.join(DATA, 'views');
const LABELS_FILE = path.join(DATA, 'asset_labels.json');
for (const d of [DATA, THUMBS, VIEWS]) fs.mkdirSync(d, { recursive: true });

// (asset_labels_1: label record)*
let assetLabels: AssetLabel[] = fs.existsSync(LABELS_FILE) ? JSON.parse(fs.readFileSync(LABELS_FILE, 'utf8')) : [];
const saveLabels = () => fs.writeFileSync(LABELS_FILE, JSON.stringify(assetLabels, null, 2));

function writePng(dir: string, name: string, dataUrl: string): string {
  const file = path.join(dir, `${name}.png`);
  fs.writeFileSync(file, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
  return file;
}

const app = express();
app.use(express.json({ limit: '40mb' }));
app.use('/thumbnails', express.static(THUMBS));

const wrap = (fn: (req: express.Request, res: express.Response) => Promise<void>) => (req: express.Request, res: express.Response) =>
  fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: String(e?.message ?? e) }); });

// ---------------- process 1 ----------------
app.get('/api/library', (_req, res) => {
  const thumbnails = ASSETS.filter((a) => fs.existsSync(path.join(THUMBS, `${a.id}.png`))).map((a) => a.id);
  res.json({ labels: assetLabels, thumbnails });
});

// output of [tool translate] assets → thumbnails (rendered in the browser)
app.post('/api/thumbnails', (req, res) => {
  const thumbs: Record<string, string> = req.body.thumbnails ?? {};
  for (const [id, url] of Object.entries(thumbs)) if (ALL_ASSET_IDS.has(id)) writePng(THUMBS, id, url);
  res.json({ ok: true });
});

// [model_1 extract]~ thumbnails → asset_labels
let labelling: Promise<void> | null = null;
app.post('/api/label-assets', wrap(async (req, res) => {
  if (req.body?.force) assetLabels = [];
  if (!labelling) labelling = labelMissing().finally(() => (labelling = null));
  await labelling;
  res.json({ labels: assetLabels });
}));

async function labelMissing() {
  const todo = ASSETS.filter((a) => !assetLabels.some((l) => l.assetId === a.id) && fs.existsSync(path.join(THUMBS, `${a.id}.png`)));
  const batches: typeof todo[] = [];
  for (let i = 0; i < todo.length; i += 6) batches.push(todo.slice(i, i + 6));
  await Promise.all(batches.map(async (batch) => {
    const items = batch.map((a) => ({ assetId: a.id, file: path.join(THUMBS, `${a.id}.png`) }));
    try {
      const out = await callModel<{ labels: any[] }>({
        role: 'model_1', system: P.labelAssetSystem, prompt: P.labelAssetPrompt(items), schema: P.labelAssetSchema, images: items.map((i) => i.file),
      });
      for (const raw of out.labels ?? []) {
        if (!batch.some((a) => a.id === raw.assetId)) continue;
        const label = validateAssetLabel(raw, raw.assetId);
        if (label && !assetLabels.some((l) => l.assetId === label.assetId)) assetLabels.push(label);
      }
      saveLabels();
    } catch (e) { console.error('labelling batch failed', e); }
  }));
}

function labelsSummary(): string {
  return [...new Set(assetLabels.map((l) => l.name))].join(', ');
}

// ---------------- process 2: suggestions ----------------
app.post('/api/suggestions', wrap(async (req, res) => {
  const { request, sceneView, scene } = req.body as { request: string; sceneView: string; scene: Scene };
  if (!request?.trim()) { res.status(400).json({ error: 'empty request' }); return; }
  const viewFile = writePng(VIEWS, randomUUID(), sceneView); // scene_view_1
  const objectParameters = extractObjectParameters(scene); // [tool extract]
  const raw = await callModel({ // [model_1 generate]~
    role: 'model_1', system: P.suggestionsSystem, prompt: P.suggestionsPrompt(request, objectParameters, labelsSummary()),
    schema: P.suggestionsSchema, images: [viewFile],
  });
  const suggestions = validateSuggestions(raw);
  if (!suggestions.length) throw new Error('model returned no valid suggestions');
  res.json({ suggestions, objectParameters, viewId: path.basename(viewFile, '.png') });
}));

// ---------------- process 2 & 5: actions (+ process 3 for add ops) ----------------
app.post('/api/actions', wrap(async (req, res) => {
  const { suggestion, scene, sceneView, viewId, previous } = req.body as { suggestion: Suggestion; scene: Scene; sceneView?: string; viewId?: string; previous?: ActionSet };
  // process 5 sends a fresh scene_view_2; process 2 reuses scene_view_1
  const viewFile = sceneView ? writePng(VIEWS, randomUUID(), sceneView) : path.join(VIEWS, `${path.basename(String(viewId))}.png`);
  const objectParameters = extractObjectParameters(scene); // object_parameters_1 / _2
  const raw = await callModel({ // [model_1 translate]~
    role: 'model_1', system: P.actionsSystem, prompt: P.actionsPrompt(suggestion, objectParameters, previous),
    schema: P.actionsSchema, images: fs.existsSync(viewFile) ? [viewFile] : undefined,
  });
  const ops = validateActionOps(raw, new Set(scene.objects.map((o) => o.id)));
  const actionSet: ActionSet = { suggestionId: suggestion.id, ops, version: (previous?.version ?? 0) + 1 };
  // process 3: [tool select] add_action → [model_1 generate]~ asset_query → [model_3 match] matched_asset
  await Promise.all(selectAddActions([actionSet]).map(async ({ index, op }) => {
    const resolved = await resolveAddAction(op);
    actionSet.ops[index] = resolved;
  }));
  res.json({ actions: actionSet });
}));

async function resolveAddAction(addAction: AddOp): Promise<AddOp> {
  const categories = [...new Set(assetLabels.map((l) => l.category))];
  const rawQuery = await callModel({ role: 'model_1', system: P.assetQuerySystem, prompt: P.assetQueryPrompt(addAction, categories), schema: P.assetQuerySchema })
    .catch(() => null);
  const assetQuery = validateAssetQuery(rawQuery) ?? { category: '', description: addAction.description, tags: [] };
  let matched: string | null = null;
  if (assetLabels.length) {
    try {
      const out = await callModel<{ assetId: string }>({ role: 'model_3', system: P.matchSystem, prompt: P.matchPrompt(assetQuery, assetLabels), schema: P.matchSchema });
      if (assetLabels.some((l) => l.assetId === out.assetId)) matched = out.assetId; // validated against the library
    } catch (e) { console.error('model_3 match failed', e); }
    matched ??= keywordMatch(assetQuery, assetLabels);
  }
  const label = assetLabels.find((l) => l.assetId === matched);
  return { ...addAction, assetId: matched ?? undefined, name: label?.name ?? addAction.description };
}

const PORT = Number(process.env.PORT || 8787);
app.listen(PORT, () => console.log(`API on http://localhost:${PORT}`));
