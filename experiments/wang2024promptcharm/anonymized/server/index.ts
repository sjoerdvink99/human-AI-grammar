import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { editRegion, embedTerms, generateImage, refinePrompt, AXES } from './models.js';
import { extractModifierTable, matchModifiers, searchDatabase, selectTopModifiers, type PromptRecord } from './tools.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const DB_FILE = fileURLToPath(new URL('../data/prompts.json', import.meta.url));
function loadDatabase(): PromptRecord[] {
  return (JSON.parse(readFileSync(DB_FILE, 'utf8')) as { records: PromptRecord[] }).records;
}

type Handler = (body: any) => Promise<unknown> | unknown;
const route = (path: string, schema: z.ZodTypeAny, fn: Handler) =>
  app.post(path, async (req, res) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
    try {
      res.json(await fn(parsed.data));
    } catch (e) {
      console.error(path, e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

const weightedKeywords = z.array(z.object({ text: z.string().min(1).max(200), weight: z.number().min(0.1).max(3) })).min(1).max(20);

// Process 1 · model_1 modify: r1 -> r2
route('/api/refine', z.object({ rawPrompt: z.string().trim().min(1).max(1000) }), async ({ rawPrompt }) => ({
  prompt: await refinePrompt(rawPrompt),
}));

// Processes 1, 5, 7 · model_2 generate: r2 (+ r33, r34) -> r3 + r4
route('/api/generate', z.object({ keywords: weightedKeywords, seed: z.number().int().optional() }), ({ keywords, seed }) =>
  generateImage(keywords, seed),
);

// Process 2 · tool_2 extract (r9* -> r10) and tool_1 select (r10 -> r11*)
app.get('/api/modifiers', (_req, res) => {
  const table = extractModifierTable(loadDatabase());
  res.json({ table, top: selectTopModifiers(table) });
});

// Process 3 · model_2 translate (r12 + r11* -> r13 + r14*) then tool_1 match (-> r15*, r16*)
route(
  '/api/explore',
  z.object({ selected: z.string().trim().min(1).max(200), modifiers: z.array(z.string().min(1).max(200)).min(1).max(80) }),
  async ({ selected, modifiers }) => {
    const vectors = await embedTerms([selected, ...modifiers]);
    const selectedVector = vectors[selected];
    const candidates = Object.fromEntries(modifiers.map((m: string) => [m, vectors[m]]));
    return { axes: AXES, selectedVector, ...matchModifiers(selected, selectedVector, candidates) };
  },
);

// Process 4 · tool_1 match: r18* against r9* -> r19* + r20*
route('/api/search', z.object({ terms: z.array(z.string().max(200)).max(20) }), ({ terms }) => ({
  results: searchDatabase(loadDatabase(), terms),
}));

// Process 8 · model_3 modify: r3 + r40 + r41 -> r3_2
route(
  '/api/edit',
  z.object({
    svg: z.string().min(20).max(200_000),
    keywords: z.array(z.string()).min(1).max(20),
    region: z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() }),
    instruction: z.string().trim().min(1).max(500),
  }),
  async ({ svg, keywords, region, instruction }) => ({ svg: await editRegion(svg, keywords, region, instruction) }),
);

const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(`${dist}/index.html`));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
