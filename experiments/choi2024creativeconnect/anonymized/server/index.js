import express from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tool1Decompose } from './tools.js';
import * as M from './models.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data', 'sessions');
const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/sessions', express.static(dataDir));

const sessionDir = (id) => {
  if (!/^[a-f0-9]{16}$/.test(String(id))) throw Object.assign(new Error('bad session id'), { status: 400 });
  return path.join(dataDir, id);
};
const route = (fn) => async (req, res) => {
  const t = Date.now();
  try { res.json(await fn(req.body || {})); }
  catch (e) { console.error(req.path, e.message); res.status(e.status || 500).json({ error: e.message }); }
  finally { console.log(`${req.path} ${Date.now() - t}ms`); }
};

// ---- Process 1 -------------------------------------------------------------
// tool_1 decompose: r1 -> r2*
app.post('/api/p1/decompose', route(async ({ image }) => {
  const m = String(image || '').match(/^data:image\/[\w+.-]+;base64,(.+)$/);
  if (!m) throw Object.assign(new Error('expected an image data URL'), { status: 400 });
  const session = crypto.randomBytes(8).toString('hex');
  const dir = sessionDir(session);
  const out = await tool1Decompose(Buffer.from(m[1], 'base64'), dir);
  return {
    session, width: out.width, height: out.height, url: `/sessions/${session}/${out.file}`,
    crops: out.crops.map((c) => ({ ...c, url: `/sessions/${session}/${c.file}` })),
  };
}));

// model_1 translate~: r2 -> r3 (one call per crop)
app.post('/api/p1/caption', route(async ({ session, file }) => {
  if (!/^crop_\d+\.png$/.test(String(file))) throw Object.assign(new Error('bad crop'), { status: 400 });
  return { caption: await M.model1Caption({ cropFile: file, cwd: sessionDir(session) }) };
}));

// model_2 extract: r3* -> r4*
app.post('/api/p1/keywords', route(async ({ captions }) => ({ keywords: await M.model2ExtractKeywords({ captions }) })));

// model_3 extract: r1 + r4* -> r5*
app.post('/api/p1/ground', route(async ({ session, keywords, width, height }) => {
  const dir = sessionDir(session);
  await fs.access(path.join(dir, 'reference.png'));
  return { groundings: await M.model3Ground({ imageFile: 'reference.png', keywords, width, height, cwd: dir }) };
}));

// ---- Process 2 -------------------------------------------------------------
app.post('/api/p2/expand', route(async ({ selected }) => ({ suggestions: await M.model2Expand({ selected }) })));

// ---- Processes 4/5/6 ---------------------------------------------------------
app.post('/api/ideas', route(async ({ keywords, region }) => {
  if (!Array.isArray(keywords) || !keywords.length) throw Object.assign(new Error('select at least one keyword'), { status: 400 });
  return { ideas: await M.model4Ideas({ keywords, region }) };
}));
app.post('/api/match', route(async ({ description, spec, candidates, mode }) => ({ match: await M.model4Match({ description, spec, candidates, mode }) })));
app.post('/api/layouts', route(async ({ ideas, aspect }) => ({ layouts: await M.model4Layouts({ ideas, aspect }) })));
app.post('/api/render', route(async ({ description, spec, layout, width, height }) => ({ svg: await M.model5Render({ description, spec, layout, width, height }) })));
app.post('/api/sketch', route(async ({ svg }) => ({ svg: await M.model6Sketch({ svg }) })));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
