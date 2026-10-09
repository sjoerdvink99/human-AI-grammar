import express, { type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  AttributesSchema,
  ConceptSchema,
  CONCEPT_TYPES,
  COPY_FORMATS,
  IdeaSchema,
  LAYOUTS,
  RefinementSchema,
  SourceLabelSchema,
  SourceSchema,
  VISUAL_STYLES,
} from '../shared/types.ts';
import * as model from './model.ts';
import { composeBoard, composeCard, composeCopyCard } from './compose.ts';
import { evaluateIdeas, searchSources, selectDiverse } from './tools.ts';
import { sanitizeSvg } from './svg.ts';

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use((req, res, next) => {
  const t = Date.now();
  res.on('finish', () => req.path.startsWith('/api') && console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - t}ms`));
  next();
});

const SelectionSchema = z.object({ sourceId: z.string(), title: z.string(), snippet: z.string(), label: SourceLabelSchema });
const VectorSchema = z.object({ ideaId: z.string(), values: z.array(z.number()) });

function route<S extends z.ZodTypeAny>(path: string, schema: S, handler: (body: z.infer<S>) => Promise<unknown> | unknown) {
  app.post(path, async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: z.prettifyError(parsed.error) });
    try {
      res.json(await handler(parsed.data));
    } catch (err) {
      console.error(path, err);
      res.status(502).json({ error: (err as Error).message });
    }
  });
}

// ---- Process 1 ----
route('/api/search', z.object({ query: z.string().min(1), brief: z.string() }), async ({ query }) => ({
  sources: await searchSources(query),
}));
route('/api/labels', z.object({ sources: z.array(SourceSchema).min(1), brief: z.string() }), async ({ sources, brief }) => ({
  labels: await model.assignLabels(sources, brief),
}));

// ---- Process 2 ----
const ExploreInput = z.object({
  selections: z.array(SelectionSchema).min(1),
  brief: z.string(),
  conceptType: z.enum(CONCEPT_TYPES),
});
route('/api/ideas/generate', ExploreInput, async ({ selections, brief, conceptType }) => ({
  ideas: await model.generateIdeas(selections, brief, conceptType),
}));
route(
  '/api/ideas/translate',
  ExploreInput.omit({ brief: true }).extend({ ideas: z.array(IdeaSchema).min(1) }),
  async ({ ideas, conceptType, selections }) => ({ vectors: await model.translateIdeas(ideas, conceptType, selections) }),
);
route('/api/ideas/evaluate', z.object({ vectors: z.array(VectorSchema).min(1), k: z.number().int().min(1).max(8).optional() }), ({ vectors, k }) => {
  const scores = evaluateIdeas(vectors);
  return { scores, shortlist: selectDiverse(vectors, scores, k ?? 4) };
});

// ---- Processes 3 and 5 (refine loops) ----
route('/api/refine/idea', z.object({ artifact: IdeaSchema, refinement: RefinementSchema }), async ({ artifact, refinement }) => ({
  artifact: await model.refineIdea(artifact, refinement),
}));
route('/api/refine/concept', z.object({ artifact: ConceptSchema, refinement: RefinementSchema }), async ({ artifact, refinement }) => ({
  artifact: await model.refineConcept(artifact, refinement),
}));

// ---- Process 4 ----
route('/api/concept', ExploreInput.extend({ attributes: AttributesSchema }), async ({ selections, brief, conceptType, attributes }) => ({
  concept: await model.generateConcept(selections, brief, conceptType, attributes),
}));

// ---- Processes 6 and 7 ----
route(
  '/api/illustration',
  z.object({ subject: z.object({ title: z.string(), text: z.string() }), style: z.enum(VISUAL_STYLES) }),
  async ({ subject, style }) => ({ svg: await model.generateIllustration(subject, style) }),
);
route(
  '/api/compose/card',
  z.object({ illustration: z.string(), title: z.string(), subtitle: z.string(), slot: z.string() }),
  ({ illustration, title, subtitle, slot }) => ({ svg: composeCard(sanitizeSvg(illustration), title, subtitle, `${slot}_`) }),
);

// ---- Process 8 ----
route('/api/copy', z.object({ concept: ConceptSchema, format: z.enum(COPY_FORMATS) }), async ({ concept, format }) => ({
  text: await model.generateCopy(concept, format),
}));
route('/api/compose/copy', z.object({ text: z.string().min(1), layout: z.enum(LAYOUTS) }), ({ text, layout }) => ({
  svg: composeCopyCard(text, layout),
}));

// ---- Process 9 ----
route('/api/compose/board', z.object({ visuals: z.array(z.string()).min(1), title: z.string() }), ({ visuals, title }) => ({
  svg: composeBoard(visuals.map(sanitizeSvg), title),
}));

const dist = join(import.meta.dirname, '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`Concept Studio API on http://localhost:${port}`));
