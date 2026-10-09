import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as steps from './steps.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (path: string, fn: Handler) =>
  app.post(path, async (req, res) => {
    const t0 = Date.now();
    try {
      const result = await fn(req.body ?? {});
      console.log(`${path} ok in ${Date.now() - t0}ms`);
      res.json(result);
    } catch (e) {
      console.error(`${path} failed:`, (e as Error).message);
      res.status(500).json({ error: (e as Error).message });
    }
  });

// Process 1
route('/api/extract-story', (b) => {
  if (!b.source_text?.trim() || !b.story_goal?.trim()) throw new Error('source_text and story_goal are required');
  return steps.extractStory(b.source_text, b.story_goal);
});
route('/api/extract-units', (b) => steps.extractUnits(b.story_pieces, b.story_links));
// Process 2
route('/api/extract-highlights', async (b) => ({
  highlights: await steps.extractHighlights(b.story_units, b.insight_labels),
}));
route('/api/generate-icon-keywords', async (b) => ({
  icon_keywords: await steps.generateIconKeywords(b.story_units, b.insight_labels, b.highlights),
}));
route('/api/translate-charts', async (b) => ({
  charts: await steps.translateCharts(b.story_units, b.insight_labels, b.highlights, b.icon_keywords),
}));
// Process 3
route('/api/generate-style', async (b) => ({
  style: await steps.generateStyle(b.story_pieces, b.story_units, b.icon_keywords),
}));
route('/api/generate-icons', async (b) => ({ icons: await steps.generateIcons(b.style, b.icon_keywords) }));
// Process 4
route('/api/refresh-style', async (b) => {
  if (b.refresh_request !== 'refresh') throw new Error('refresh_request must be "refresh"');
  return { style: await steps.refreshStyle(b.style, b.story_pieces) };
});

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
