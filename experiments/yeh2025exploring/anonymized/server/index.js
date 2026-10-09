import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import * as T from './tools.js';
import * as M from './models.js';

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.resolve('public')));

// Session state (single user, in memory). Names follow the design identifiers.
const S = {
  r1: [], r2: [], pca: null, r3: [], // corpus, embeddings, projection, coords
  r7: null, r8: null,                // cluster labels + names
  r11: [], r12: [], sae: null, r14: [], r15: [], // feature training corpus → features + labels
};

const route = (p, fn) => app.post(p, async (req, res) => {
  try { res.json(await fn(req.body || {})); }
  catch (e) { console.error(p, e); res.status(500).json({ error: e.message }); }
});
const needCorpus = () => { if (!S.r1.length) throw new Error('Load and embed a corpus first.'); };
const needFeatures = () => { if (!S.sae) throw new Error('Train features first (Features tab).'); };
const cleanTexts = a => [...new Set((a || []).map(s => String(s).trim()).filter(Boolean))];

app.get('/api/sample', (_q, res) => res.json({ ...JSON.parse(fs.readFileSync('data/sample.json', 'utf8')), axes: M.AXES }));
app.get('/api/state', (_q, res) => res.json({
  axes: M.AXES, r1: S.r1, r2: S.r2, r3: S.r3, r7: S.r7, r8: S.r8,
  features: S.sae ? S.r15.map((label, j) => ({ label, top: S.r14[j] })) : null,
}));

// Process 1: r1 → [model_1 translate] r2 → [tool_1 translate] r3 (→ tool_2 renders r4 in the browser)
route('/api/corpus', async ({ texts }) => {
  const r1 = cleanTexts(texts);
  if (r1.length < 3) throw new Error('Need at least 3 distinct texts.');
  const r2 = await M.embedTexts(r1);
  S.pca = T.fitPCA(r2);
  Object.assign(S, { r1, r2, r3: T.projectPCA(S.pca, r2), r7: null, r8: null });
  return { r1: S.r1, r2: S.r2, r3: S.r3 };
});

// Process 2: r1 + r2 → [tool_3 assign] r7 → [model_2 generate]~ r8
route('/api/clusters', async ({ k = 6 }) => {
  needCorpus();
  const { labels } = T.kmeans(S.r2, Number(k));
  const K = Math.max(...labels) + 1;
  const groups = Array.from({ length: K }, (_, j) => S.r1.filter((_, i) => labels[i] === j));
  S.r7 = labels; S.r8 = await M.nameClusters(groups);
  return { r7: S.r7, r8: S.r8 };
});

// Process 3: r4 + r1 → [human specify] r9 → [tool_2 select] r10
route('/api/filter', async ({ r9 }) => {
  needCorpus();
  const idx = T.filterTexts(S.r1, S.r2, S.r7, M.AXES, r9);
  return { indices: idx, r10: idx.map(i => S.r1[i]) };
});

// Process 4: r11 → [model_1 translate] r12 → [model_3 train] r13 → [tool_4 match] r14 → [model_4 generate]~ r15
route('/api/features/train', async ({ texts, k = 12 }) => {
  const r11 = cleanTexts(texts);
  if (r11.length < 8) throw new Error('Need at least 8 training texts.');
  const r12 = await M.embedTexts(r11);
  const sae = T.trainSAE(r12, { k: Number(k) });
  const r14 = T.topTexts(sae, r12, r11, 5);
  const r15 = await M.labelFeatures(r14);
  Object.assign(S, { r11, r12, sae, r14, r15 });
  return { features: r15.map((label, j) => ({ label, top: r14[j] })) };
});

// Process 5: r5 + r6 + r13 + r15 → [tool_4 match] r16
route('/api/steer/match', async ({ r6 }) => {
  needFeatures();
  return { r16: T.matchFeatures(S.sae, S.r15, r6) };
});
// Process 5 cont.: r6 + r17 + r18 → [tool_5 modify] r19 → [model_5 translate] r20 → [model_6 modify]~ r21
route('/api/steer/run', async ({ r6, r17 = [], r18 = 1 }) => {
  needFeatures();
  if (!r17.length) throw new Error('Change at least one feature.');
  const r19 = T.steer(S.sae, r6, r17, Number(r18));
  const r20 = await M.invertEmbedding(r19);
  const r21 = await M.polish(r20, 3);
  return { r19, r20, r21 };
});

// Process 6: r22 → [tool_4 match] r23
route('/api/region', async ({ r22 }) => {
  needCorpus();
  return { r23: T.inRegion(S.r3, S.r1, r22) };
});
// Process 6 cont.: r24 + r25 → [model_1 translate] r26 → [tool_5 interpolate] r27 → [model_5 translate] r28 → [model_6 modify]~ r29
route('/api/interpolate', async ({ r6, r24, r25 = 3 }) => {
  if (!r24?.trim()) throw new Error('Target text is empty.');
  const [r26] = await M.embedTexts([r24]);
  const r27 = T.interpolate(r6, r26, Number(r25));
  const r28 = await M.invertMany(r27);
  const r29 = await M.polishEach(r28);
  return { r26, r27, r28, r29 };
});

// Process 7: r5 → [model_6 generate]~ r30 ; r5 + r31 + r32 → [model_6 generate]~ r33
route('/api/variations', async ({ r5 }) => ({ r30: await M.suggestVariations(r5, 4) }));
route('/api/rewrite', async ({ r5, r31, r32 = 3 }) => {
  if (!r31?.trim()) throw new Error('Instruction is empty.');
  return { r33: await M.rewrite(r5, r31, Number(r32)) };
});

// Processes 8–10: texts → [model_1 translate] numeric* → [tool_1 translate] spatial* (same fitted PCA) → composed in browser
route('/api/place', async ({ texts }) => {
  needCorpus();
  const t = (texts || []).map(String);
  const vecs = await M.embedTexts(t);
  return { vecs, coords: T.projectPCA(S.pca, vecs) };
});

// tool_1 translate for vectors already embedded (e.g. the interpolation target r26)
route('/api/project', async ({ vecs }) => {
  needCorpus();
  return { coords: T.projectPCA(S.pca, vecs || []) };
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
