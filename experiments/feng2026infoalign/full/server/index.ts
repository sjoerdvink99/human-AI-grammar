import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractHighlights,
  extractStoryPieces,
  extractStoryUnits,
  generateIconKeywords,
  generateIcons,
  generateStyle,
  refreshColors,
  translateCharts,
} from './operations.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (p: string, fn: Handler) =>
  app.post(p, async (req, res) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(p, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

// Process 1
route('/api/story/pieces', (b) => extractStoryPieces(b.sourceText ?? '', b.storyGoal ?? ''));
route('/api/story/units', async (b) => ({
  units: await extractStoryUnits(b.sourceText ?? '', b.storyGoal ?? '', b.pieces ?? [], b.links ?? []),
}));
// Process 2
route('/api/encodings/highlights', async (b) => ({ highlights: await extractHighlights(b.units ?? []) }));
route('/api/encodings/icon-keywords', async (b) => ({
  iconKeywords: await generateIconKeywords(b.units ?? [], b.highlights ?? [], b.pieceIds ?? []),
}));
route('/api/encodings/charts', async (b) => ({ charts: await translateCharts(b.units ?? [], b.highlights ?? []) }));
// Process 3
route('/api/style', async (b) => ({ style: await generateStyle(b.pieces ?? [], b.units ?? [], b.iconKeywords ?? []) }));
route('/api/icons', async (b) => {
  // model_2 calls run in parallel batches of 3 keywords to keep latency down
  const kws = b.iconKeywords ?? [];
  const batches: (typeof kws)[] = [];
  for (let i = 0; i < kws.length; i += 3) batches.push(kws.slice(i, i + 3));
  const results = await Promise.all(batches.map((batch) => generateIcons(b.style, batch)));
  return { icons: results.flat() };
});
// Process 4
route('/api/style/refresh', async (b) => ({
  style: await refreshColors(b.style, b.pieces ?? [], b.previous ?? []),
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
