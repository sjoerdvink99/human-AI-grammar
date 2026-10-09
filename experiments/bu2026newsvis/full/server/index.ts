// API server. Each route is one transformation from design.json (see README "Design → code").
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { decompose, assign, composeSections, composeScript } from './narrative.ts';
import { VectorIndex } from './vectorIndex.ts';
import { generateMetaphor, expandPrompts } from './illustrations.ts';
import { generateImage, ASSET_DIR } from './imageGen.ts';
import { matchFinancialData } from './financialData.ts';
import { filterTable, parseCsv } from './tableFilter.ts';
import { generateChartSpec, validateSpec, withData } from './chartSpec.ts';
import { generateAnimationPlans } from './animationPlan.ts';
import { synthesize } from './tts.ts';
import type { KnowledgeEntry } from '../shared/types.ts';

const knowledge: KnowledgeEntry[] = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, 'data/financialKnowledge.json'), 'utf8'),
);
const index = new VectorIndex(knowledge);

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use('/assets-gen', express.static(ASSET_DIR));

type Handler = (body: any) => Promise<unknown>;
function route(p: string, h: Handler) {
  app.post(p, async (req, res) => {
    const t0 = Date.now();
    try {
      const out = await h(req.body ?? {});
      console.log(`${p} ok ${Date.now() - t0}ms`);
      res.json(out);
    } catch (e) {
      console.error(`${p} failed:`, (e as Error).message);
      res.status(500).json({ error: (e as Error).message });
    }
  });
}

app.get('/api/knowledge', (_req, res) => res.json(knowledge));

// Process 1
route('/api/narrative/decompose', async ({ fragments }) => ({ chunks: await decompose(fragments, knowledge) }));
route('/api/narrative/match', async ({ chunks }) => ({
  matches: chunks.map((c: any) => ({
    chunkId: c.id,
    entries: index.search(c.text, 3).map(({ entry, score }) => ({ id: entry.id, attribute: entry.attribute, name: entry.name, score: +score.toFixed(3) })),
  })),
}));
route('/api/narrative/assign', async ({ chunks, matches }) => ({ labels: await assign(chunks, matches, knowledge) }));
route('/api/narrative/sections', async ({ chunks, labels }) => ({ sections: await composeSections(chunks, labels) }));
route('/api/narrative/script', async ({ sections, fragments }) => ({ script: await composeScript(sections, fragments) }));

// Process 3 / 4
route('/api/illustrations/metaphor', async ({ script, settings }) => ({ metaphor: await generateMetaphor(script, settings) }));
route('/api/illustrations/prompts', async ({ script, settings, metaphor }) => ({ prompts: await expandPrompts(script, settings, metaphor) }));
route('/api/illustrations/generate', async ({ prompt, aspect }) => ({ url: await generateImage(prompt, aspect) }));

// Process 5 / 6
route('/api/data/edgar', async ({ script, timeRange }) => matchFinancialData(script, timeRange, knowledge));
route('/api/data/parse-csv', async ({ text }) => ({ table: parseCsv(text) }));
route('/api/data/filter', async ({ script, table, timeRange }) => ({ data: await filterTable(script, table, timeRange) }));

// Process 7 / 8
route('/api/charts/spec', async ({ table, metaphor, clip }) => generateChartSpec(table, metaphor, clip));
route('/api/charts/validate', async ({ spec, table }) => ({ check: validateSpec(spec, table), full: withData(spec, table) }));

// Process 9 / 10
route('/api/animations/plan', async ({ spec, table, script, clip }) => ({
  plans: await generateAnimationPlans(spec, table, script, clip, knowledge),
}));
route('/api/tts', async ({ items }) => ({
  segments: await Promise.all(items.map(async (it: { id: string; text: string }) => ({ planId: it.id, ...(await synthesize(it.text)) }))),
}));

// production: serve built frontend
const dist = path.resolve(import.meta.dirname, '../dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
