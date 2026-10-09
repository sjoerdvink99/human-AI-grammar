// HTTP API: one route per model/tool step (or tightly chained steps with no human in between).
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import * as M from './models.ts';
import { embedTexts } from './embed.ts';
import { filterDescriptions, filterImages } from './filter.ts';
import type { VisualDescription } from '../src/types.ts';

const app = express();
app.use(express.json({ limit: '40mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (p: string, h: Handler) =>
  app.post(p, async (req: Request, res: Response) => {
    try {
      res.json(await h(req.body ?? {}));
    } catch (e) {
      console.error(`[error] ${p}`, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

function need(body: any, ...keys: string[]) {
  for (const k of keys) if (body[k] === undefined || body[k] === null || body[k] === '') throw new Error(`missing ${k}`);
}

// Process 1, steps 4–5: model_2 generate~ → model_2 select
route('/api/associations/generate', async (b) => {
  need(b, 'found_object', 'association_settings');
  const association_candidates = await M.generateAssociations(b.found_object, b.association_settings);
  const associations = await M.selectAssociations(b.found_object, association_candidates);
  return { association_candidates, associations };
});

// Process 1, steps 8–10: model_2 generate~ → model_3 translate → tool_1 select
route('/api/descriptions/generate', async (b) => {
  need(b, 'found_object', 'association', 'visual_settings');
  const description_candidates = await M.generateDescriptions(b.found_object, b.association, b.visual_settings, 6);
  const description_embeddings = await embedTexts(description_candidates);
  const { kept, dropped } = filterDescriptions(description_candidates, description_embeddings, { max: 4 });
  return {
    description_candidates,
    dropped: dropped.map((d) => ({ text: description_candidates[d.index], reason: d.reason })),
    visual_descriptions: kept.map((i) => description_candidates[i]),
  };
});

// Process 1, steps 11–12: model_2 extract → model_2 expand~
route('/api/descriptions/elements', async (b) => {
  need(b, 'visual_descriptions', 'association', 'visual_settings');
  const elements = await M.extractElements(b.visual_descriptions, b.association);
  const suggested_elements = await M.expandElements(b.visual_descriptions, elements, b.association, b.visual_settings);
  const out: VisualDescription[] = b.visual_descriptions.map((text: string, i: number) => ({
    text,
    elements: elements[i],
    suggested: suggested_elements[i],
  }));
  return { visual_descriptions: out };
});

// Process 1, step 14: model_2 generate~ layout
route('/api/layout', async (b) => {
  need(b, 'found_object', 'object_box', 'description', 'chosen_elements');
  return { layout: await M.generateLayout(b.found_object, b.object_box, b.description, b.chosen_elements) };
});

// Process 1, step 18: model_2 compose~ image_prompt
route('/api/image-prompt', async (b) => {
  need(b, 'found_object', 'sketch', 'description', 'chosen_elements', 'layout', 'style');
  return {
    image_prompt: await M.composeImagePrompt(b.found_object, b.sketch, b.description, b.chosen_elements, b.layout, b.style),
  };
});

// Process 1 steps 19–20 and Process 4: model_4 generate~ → tool_1 select
route('/api/images', async (b) => {
  need(b, 'sketch', 'layout', 'image_prompt');
  const n = Math.max(1, Math.min(6, Number(b.n) || 4));
  const image_candidates = await M.generateImages(b.sketch, b.layout, b.image_prompt, n);
  const { kept, dropped } = filterImages(image_candidates, b.layout);
  return { candidate_count: image_candidates.length, reference_images: kept, dropped };
});

// Process 2: model_2 generate~ → model_2 select
route('/api/associations/variants', async (b) => {
  need(b, 'found_object', 'association', 'association_settings', 'association_variant_settings');
  const association_variants_1 = await M.generateAssociationVariants(
    b.found_object,
    b.association,
    b.association_settings,
    b.association_variant_settings,
  );
  const association_variants_2 = await M.selectAssociationVariants(b.found_object, association_variants_1);
  return { association_variants_1, association_variants_2 };
});

// Process 3: model_2 modify~ description
route('/api/description/refine', async (b) => {
  need(b, 'description', 'chosen_elements', 'visual_settings');
  return {
    description: await M.refineDescription(
      b.description,
      b.previous_elements ?? [],
      b.chosen_elements,
      b.visual_settings,
    ),
  };
});

const dist = path.resolve(import.meta.dirname, '..', 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT) || 8787;
app.listen(port, () => console.log(`API on http://localhost:${port}`));
