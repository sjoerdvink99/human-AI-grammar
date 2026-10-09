import express from 'express';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { classifyImage, detectObjects } from './vision.js';
import { searchAssets } from './catalog.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
const app = express();
app.use(express.json({ limit: '12mb' }));
app.use(express.static(join(root, 'public')));
app.use('/vendor/three', express.static(join(root, 'node_modules/three')));

const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req)); } catch (e) {
    console.error(e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
};

// model_1 assign: camera frame -> object_class
app.post('/api/classify', wrap((req) => classifyImage(req.body.image)));
// model_2 extract: camera frame -> object_boxes
app.post('/api/detect', wrap(async (req) => ({ boxes: await detectObjects(req.body.image) })));
// poly_assets: online model library stand-in
app.get('/api/assets', wrap((req) => ({ assets: searchAssets(req.query.q) })));

async function readJson(name, fallback) {
  try { return JSON.parse(await readFile(join(dataDir, name), 'utf8')); } catch { return fallback; }
}
async function writeJson(name, value) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, name), JSON.stringify(value, null, 2));
  return value;
}

// virtual_scene persistence (so Play can start from what Build produced, even after reload)
app.get('/api/scene', wrap(() => readJson('scene.json', null)));
app.put('/api/scene', wrap((req) => writeJson('scene.json', req.body)));
// Sandbox themes (sandbox_scene + custom_proxy_library)
app.get('/api/themes', wrap(() => readJson('themes.json', [])));
app.post('/api/themes', wrap(async (req) => {
  const themes = await readJson('themes.json', []);
  const theme = req.body;
  if (!theme?.sandbox_scene?.id || !Array.isArray(theme.custom_proxy_library)) throw Object.assign(new Error('invalid theme'), { status: 400 });
  const next = [...themes.filter((t) => t.sandbox_scene.id !== theme.sandbox_scene.id), theme];
  await writeJson('themes.json', next);
  return theme;
}));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
