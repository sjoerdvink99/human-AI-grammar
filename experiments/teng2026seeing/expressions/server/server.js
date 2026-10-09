import express from 'express';
import path from 'node:path';
import * as steps from './steps.js';
import { tool3Match, EMBEDDING_DIMS } from './tools.js';
import { loadCards, applyCardChange, clearCards, deleteCard } from './memory.js';

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.resolve('public')));

const route = (fn) => async (req, res) => {
  try { res.json(await fn(req.body || {})); }
  catch (e) { console.error(e); res.status(500).json({ error: String(e.message || e) }); }
};

// object_cards*
app.get('/api/cards', route(async () => ({ object_cards: await loadCards(), dims: EMBEDDING_DIMS })));
app.delete('/api/cards', route(async () => { await clearCards(); return { ok: true }; }));
app.delete('/api/cards/:id', async (req, res) => { await deleteCard(req.params.id); res.json({ ok: true }); });

// 1  [model_1 extract]
app.post('/api/model_1/extract', route(({ frame }) => steps.model1Extract({ frame })));
// 4  [model_2 extract]~
app.post('/api/model_2/extract', route((b) => steps.model2Extract(b)));
// 5  [model_3 translate]
app.post('/api/model_3/translate', route((b) => steps.model3Embed(b)));
// 6  [tool_3 match]
app.post('/api/tool_3/match', route(async ({ current_state, object_embedding }) =>
  ({ memory_match: tool3Match(current_state, object_embedding, await loadCards()) })));
// 7  [model_2 compose]~
app.post('/api/model_2/compose', route((b) => steps.model2Compose(b)));
// 8  [model_2 select]
app.post('/api/model_2/select', route((b) => steps.model2SelectStrategy(b)));
// 9  [model_2 generate]~
app.post('/api/model_2/generate', route((b) => steps.model2Generate(b)));
// 13 [model_2 evaluate]~
app.post('/api/model_2/evaluate', route((b) => steps.model2Evaluate(b)));
// 14 [model_2 modify]~  -> updated object_cards*
app.post('/api/model_2/modify', route(async (b) => {
  const object_cards = await loadCards();
  const { change, meta } = await steps.model2ModifyCards({ ...b, object_cards });
  const applied = change.action === 'none' ? { action: 'none', card: null } : await applyCardChange(change, b.object_embedding);
  return { change, applied, object_cards: await loadCards(), meta };
}));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
