import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { collectGame, listGames, CLIP_DIR } from './tools/tool1_nbaClient.ts';
import { customizeChart, editStoryline, jobs, reviseDescription, startGenerateNews } from './pipeline/processes.ts';
import { getStory, listStories } from './pipeline/store.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/clips', express.static(CLIP_DIR));

type Req = express.Request<Record<string, string>>;
const wrap = (fn: (req: Req, res: express.Response) => Promise<unknown>) => (req: Req, res: express.Response) =>
  fn(req, res).catch((err: Error & { status?: number }) => res.status(err.status ?? 500).json({ error: err.message }));

app.get('/api/games', (_req, res) => res.json(listGames()));

// Process 1 — Collect game data: (game_id) -> [tool_1 execute] -> box_scores + events + metadata + video_clips
app.get('/api/games/:gameId', wrap(async (req, res) => res.json(await collectGame(req.params.gameId))));

// Process 2 — Generate sports news (background job, polled)
app.post('/api/stories', wrap(async (req, res) => {
  const { gameId, insight } = req.body ?? {};
  if (!gameId || typeof insight !== 'string' || !insight.trim()) return res.status(400).json({ error: 'gameId and insight are required' });
  if (insight.length > 600) return res.status(400).json({ error: 'Insight is too long (max 600 characters).' });
  await collectGame(gameId); // validate early
  res.json(startGenerateNews(gameId, insight.trim()));
}));
app.get('/api/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  return j ? res.json(j) : res.status(404).json({ error: 'job not found' });
});

app.get('/api/stories', (_req, res) => res.json(listStories()));
app.get('/api/stories/:id', (req, res) => {
  const s = getStory(req.params.id);
  return s ? res.json(s) : res.status(404).json({ error: 'Story not found' });
});

// Process 4 — Edit storyline
app.put('/api/stories/:id/order', wrap(async (req, res) => res.json(await editStoryline(req.params.id, req.body?.order ?? []))));
// Process 5 — Revise an episode description
app.put('/api/stories/:id/episodes/:eid/description', wrap(async (req, res) => res.json(await reviseDescription(req.params.id, req.params.eid, String(req.body?.description ?? '')))));
// Process 6 — Customize charts
app.put('/api/stories/:id/episodes/:eid/chart', wrap(async (req, res) => res.json(await customizeChart(req.params.id, req.params.eid, req.body))));

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/clips).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3017);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
