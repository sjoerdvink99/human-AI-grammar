import express, { type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PipelineMessage } from '../shared/types.ts';
import { listGames, loadGame } from './tools/tool1_game.ts';
import { translateGameflow } from './tools/tool5_charts.ts';
import { extractEventDetail } from './tools/tool5_facts.ts';
import { customizeCharts, reorderNews, reviseDescriptions, runStory } from './pipeline.ts';

const app = express();
app.use(express.json({ limit: '10mb' }));

const wrap = (fn: (req: express.Request, res: Response) => unknown) => async (req: express.Request, res: Response) => {
  try { res.json(await fn(req, res)); } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); }
};

/** Streams pipeline progress as NDJSON so the UI can show each step as it completes. */
async function stream(res: Response, run: (send: (m: PipelineMessage) => void) => Promise<void>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  const send = (m: PipelineMessage) => res.write(JSON.stringify(m) + '\n');
  try { await run(send); } catch (e) { send({ type: 'error', message: e instanceof Error ? e.message : String(e) }); }
  res.end();
}

// Process 1 — tool_1 execute
app.get('/api/games', wrap(() => listGames()));
app.get('/api/games/:id', wrap((req) => loadGame(String(req.params.id))));

// Process 2 — insight -> news
app.post('/api/story', (req, res) => stream(res, async (send) => {
  const { gameId, insight } = req.body as { gameId: string; insight: string };
  if (!insight?.trim()) throw new Error('Write an insight first');
  const { news, context } = await runStory(gameId, insight.trim(), (trace) => send({ type: 'step', trace }));
  send({ type: 'done', news, context });
}));

// Process 3 — gameflow + event detail
app.post('/api/gameflow', wrap((req) => translateGameflow(loadGame(req.body.gameId).events)));
app.post('/api/event-detail', wrap((req) => extractEventDetail(Number(req.body.eventId), loadGame(req.body.gameId).events, req.body.news ?? null)));

// Process 4 — reorder
app.post('/api/reorder', wrap((req) => reorderNews(req.body.news, req.body.order)));

// Process 5 — edit descriptions
app.post('/api/revise', (req, res) => stream(res, async (send) => {
  const news = await reviseDescriptions(req.body.news, req.body.edits, (trace) => send({ type: 'step', trace }));
  send({ type: 'done', news });
}));

// Process 6 — customise facts and charts
app.post('/api/customize', wrap((req) => customizeCharts(req.body.news, req.body.edits, () => {})));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3017);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
