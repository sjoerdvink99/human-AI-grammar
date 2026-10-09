import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { GENERATOR_MODELS } from '../shared/types';
import {
  assignLabels,
  evaluateDimensions,
  expandNote,
  extractImageGraph,
  generateImage,
  proposeDimensions,
  suggestPrompts,
  suggestQuestions,
} from './prompts';

const app = express();
app.use(express.json({ limit: '20mb' }));

const Image = z.object({ id: z.string(), svg: z.string() });
const Graph = z.object({
  version: z.number(),
  root: z.string(),
  dimensions: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string().optional(),
      values: z.array(z.object({ id: z.string(), name: z.string() })),
      source: z.enum(['extracted', 'user', 'suggested']),
    }),
  ),
  sets: z.array(z.object({ id: z.string(), prompt: z.string() })),
});

function route<S extends z.ZodTypeAny>(p: string, schema: S, handler: (body: z.infer<S>) => Promise<unknown>) {
  app.post(p, async (req, res) => {
    const started = Date.now();
    try {
      const body = schema.parse(req.body);
      const out = await handler(body);
      console.log(`${p} ok ${Date.now() - started}ms`);
      res.json(out);
    } catch (e: any) {
      console.error(`${p} failed:`, e?.message ?? e);
      res.status(e instanceof z.ZodError ? 400 : 500).json({ error: e?.message ?? String(e) });
    }
  });
}

// P1, P5 · model_1 generate~
route(
  '/api/images/generate',
  z.object({ prompt: z.string().min(1), model: z.enum(GENERATOR_MODELS), index: z.number().int().min(0) }),
  async (b) => ({ svg: await generateImage(b.prompt, b.model, b.index) }),
);

// P1 · model_2 extract~
route('/api/graph/extract', z.object({ prompt: z.string(), image: Image }), async (b) => extractImageGraph(b.prompt, b.image));

// P2, P4, P5, P6 · model_3 assign
route(
  '/api/labels/assign',
  z.object({
    images: z.array(Image).min(1),
    dimensions: z
      .array(z.object({ id: z.string(), name: z.string(), description: z.string().optional(), values: z.array(z.object({ name: z.string() })) }))
      .min(1),
  }),
  async (b) => ({ labels: await assignLabels(b.images, b.dimensions) }),
);

// P3 · model_4 generate~ (questions)
route('/api/discover/questions', z.object({ prompt: z.string(), images: z.array(Image), graph: Graph }), async (b) => ({
  questions: await suggestQuestions(b.prompt, b.images, b.graph),
}));

// P3 · model_4 generate~ (candidates + evidence)
route('/api/discover/candidates', z.object({ question: z.string().min(1), images: z.array(Image), graph: Graph }), async (b) => ({
  candidates: await proposeDimensions(b.question, b.images, b.graph),
}));

// P3 · model_4 evaluate
route(
  '/api/discover/evaluate',
  z.object({
    candidates: z.array(
      z.object({ name: z.string(), description: z.string(), values: z.array(z.string()), rationale: z.string(), evidenceImageIds: z.array(z.string()) }),
    ),
    images: z.array(Image),
    graph: Graph,
  }),
  async (b) => ({ scores: await evaluateDimensions(b.candidates, b.images, b.graph) }),
);

// P5 · model_4 generate~ (prompt variants)
route('/api/variants/prompts', z.object({ prompt: z.string(), images: z.array(Image), graph: Graph }), async (b) => ({
  prompts: await suggestPrompts(b.prompt, b.images, b.graph),
}));

// P8 · model_5 expand~
route(
  '/api/report/expand',
  z.object({ note: z.string().min(1), selected: z.array(z.object({ caption: z.string(), detail: z.string() })) }),
  async (b) => ({ text: await expandNote(b.note, b.selected) }),
);

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
