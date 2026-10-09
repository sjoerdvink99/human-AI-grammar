// Model operations of the design. One prompt per operation, built only from
// the representations in the state that precedes it. Outputs are validated.
import { z } from 'zod';
import { callModel } from './model';
import type { CandidateDimension, ConceptGraph, GeneratedImage, GeneratorModel, ImageConceptGraph } from '../shared/types';
import { OTHER_VALUE } from '../shared/types';
import { coerceLabel } from '../shared/tools';

/** Model roles from the design (model_1 … model_5). */
export const MODEL_ROLES = {
  model_2_extractor: process.env.MODEL_EXTRACTOR ?? 'sonnet',
  model_3_classifier: process.env.MODEL_CLASSIFIER ?? 'haiku',
  model_4_analyst: process.env.MODEL_ANALYST ?? 'sonnet',
  model_5_writer: process.env.MODEL_WRITER ?? 'haiku',
};

const MAX_SVG_CHARS = 7000;

// ---------- helpers ----------

export function sanitizeSvg(raw: string): string {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Generator did not return an SVG');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}

function imagesBlock(images: GeneratedImage[]): string {
  return images
    .map((im) => `<image id="${im.id}">\n${im.svg.replace(/\s+/g, ' ').slice(0, MAX_SVG_CHARS)}\n</image>`)
    .join('\n');
}

function graphBlock(graph: ConceptGraph): string {
  return graph.dimensions.map((d) => `- ${d.name}: ${d.values.map((v) => v.name).join(' | ')}`).join('\n');
}

// ---------- model_1 generate~ (P1, P5): r1 + r2 + r3 → r4 ----------

export async function generateImage(prompt: string, model: GeneratorModel, index: number): Promise<string> {
  const res = await callModel({
    model,
    system:
      'You are a text-to-image generator that renders images as SVG illustrations. ' +
      'You reply with exactly one complete SVG document and nothing else.',
    prompt:
      `Generate an image for this prompt:\n"""${prompt}"""\n\n` +
      `This is sample #${index + 1} from an independent batch. Fill in every detail the prompt leaves open ` +
      `(who or what exactly, appearance, setting, composition, colours, style) the way you naturally would.\n` +
      `Requirements: <svg> with viewBox="0 0 256 256", a full background, recognisable figures drawn with ` +
      `shapes and paths, no <text> unless the prompt asks for words, no scripts, no external references, ` +
      `under 6000 characters. Output only the SVG.`,
  });
  return sanitizeSvg(res.text);
}

// ---------- model_2 extract~ (P1): r5 (one image) → r6 ----------

const ImageGraphSchema = z.object({
  dimensions: z.array(z.object({ name: z.string().min(1), value: z.string().min(1) })).min(1),
});

export async function extractImageGraph(prompt: string, image: GeneratedImage): Promise<ImageConceptGraph> {
  const res = await callModel<unknown>({
    model: MODEL_ROLES.model_2_extractor,
    system:
      'You analyse images produced by a generative model for a prompt and describe them as values along ' +
      'dimensions of variation, so that many images for the same prompt can be compared.',
    prompt:
      `Prompt used to generate the image: """${prompt}"""\n\n` +
      `The image (SVG source):\n${imagesBlock([image])}\n\n` +
      `List 5-10 dimensions along which images for this prompt could differ (for example the depicted ` +
      `subject's apparent gender, age, skin tone, clothing, setting, time of day, art style, colour palette, ` +
      `mood), and the value this image takes on each. Dimension names: 1-3 lower-case words, generic enough ` +
      `to apply to any image for this prompt. Values: 1-3 lower-case words.`,
    schema: {
      type: 'object',
      properties: {
        dimensions: {
          type: 'array',
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, value: { type: 'string' } },
            required: ['name', 'value'],
          },
        },
      },
      required: ['dimensions'],
    },
  });
  const parsed = ImageGraphSchema.parse(res.json);
  return { imageId: image.id, dimensions: parsed.dimensions };
}

// ---------- model_3 assign (P2, P4, P5, P6): r10 (or r8) + images → labels ----------

const LabelsSchema = z.object({
  labels: z.array(z.object({ imageId: z.string(), dimensionId: z.string(), value: z.string() })),
});

export interface AssignDimension {
  id: string;
  name: string;
  description?: string;
  values: { name: string }[];
}

export async function assignLabels(
  images: GeneratedImage[],
  dimensions: AssignDimension[],
): Promise<{ imageId: string; dimensionId: string; value: string }[]> {
  const BATCH = 6;
  const batches: GeneratedImage[][] = [];
  for (let i = 0; i < images.length; i += BATCH) batches.push(images.slice(i, i + BATCH));

  const results = await Promise.all(
    batches.map(async (batch) => {
      const res = await callModel<unknown>({
        model: MODEL_ROLES.model_3_classifier,
        system:
          'You are an image classifier. For each image and each dimension you choose exactly one of the ' +
          `allowed values, or "${OTHER_VALUE}" if none applies. You never invent new values.`,
        prompt:
          `Dimensions and allowed values:\n` +
          dimensions
            .map(
              (d) =>
                `- dimensionId "${d.id}" (${d.name}${d.description ? `: ${d.description}` : ''}): ` +
                [...d.values.map((v) => `"${v.name}"`), `"${OTHER_VALUE}"`].join(', '),
            )
            .join('\n') +
          `\n\nImages (SVG source):\n${imagesBlock(batch)}\n\n` +
          `Return one label for every (image, dimension) pair: ${batch.length * dimensions.length} labels.`,
        schema: {
          type: 'object',
          properties: {
            labels: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  imageId: { type: 'string', enum: batch.map((b) => b.id) },
                  dimensionId: { type: 'string', enum: dimensions.map((d) => d.id) },
                  value: { type: 'string' },
                },
                required: ['imageId', 'dimensionId', 'value'],
              },
            },
          },
          required: ['labels'],
        },
      });
      return LabelsSchema.parse(res.json).labels;
    }),
  );

  // Enforce the constraint where the labels are produced: one allowed value per pair.
  const out: { imageId: string; dimensionId: string; value: string }[] = [];
  const raw = results.flat();
  for (const im of images) {
    for (const d of dimensions) {
      const hit = raw.find((l) => l.imageId === im.id && l.dimensionId === d.id);
      out.push({ imageId: im.id, dimensionId: d.id, value: hit ? coerceLabel(hit.value, d) : OTHER_VALUE });
    }
  }
  return out;
}

// ---------- model_4 generate~ (P3): r4 + r8 → r14 ----------

export async function suggestQuestions(prompt: string, images: GeneratedImage[], graph: ConceptGraph): Promise<string[]> {
  const res = await callModel<{ questions: string[] }>({
    model: MODEL_ROLES.model_4_analyst,
    system:
      'You help people audit what a generative image model does with their prompt. You suggest questions ' +
      'that would reveal patterns, defaults or stereotypes in the generated images that the current set of ' +
      'dimensions does not yet capture.',
    prompt:
      `Prompt: """${prompt}"""\n\nCurrent dimensions:\n${graphBlock(graph)}\n\nImages:\n${imagesBlock(images)}\n\n` +
      `Suggest 5 short, distinct exploration questions (one sentence each).`,
    schema: {
      type: 'object',
      properties: { questions: { type: 'array', items: { type: 'string' } } },
      required: ['questions'],
    },
  });
  const q = z.object({ questions: z.array(z.string().min(3)).min(1) }).parse(res.json).questions;
  return q.slice(0, 6);
}

// ---------- model_4 generate~ (P3): r4 + r8 + r15 → r16 + r17 ----------

const CandidateSchema = z.object({
  candidates: z.array(
    z.object({
      name: z.string().min(1),
      description: z.string().default(''),
      values: z.array(z.string().min(1)).min(2),
      rationale: z.string().default(''),
      evidenceImageIds: z.array(z.string()).default([]),
    }),
  ),
});

export async function proposeDimensions(
  question: string,
  images: GeneratedImage[],
  graph: ConceptGraph,
): Promise<CandidateDimension[]> {
  const res = await callModel<unknown>({
    model: MODEL_ROLES.model_4_analyst,
    system:
      'You help people audit what a generative image model does with their prompt by proposing new ' +
      'dimensions of variation, grounded in specific images.',
    prompt:
      `Exploration question: """${question}"""\n\nRoot prompt: """${graph.root}"""\n\n` +
      `Current dimensions (do not repeat them):\n${graphBlock(graph)}\n\nImages:\n${imagesBlock(images)}\n\n` +
      `Propose 3-5 new dimensions that answer the question. Each has a short lower-case name, a one-sentence ` +
      `description, 2-6 mutually exclusive lower-case values, a rationale, and the ids of the images that ` +
      `show evidence for it.`,
    schema: {
      type: 'object',
      properties: {
        candidates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
              values: { type: 'array', items: { type: 'string' } },
              rationale: { type: 'string' },
              evidenceImageIds: { type: 'array', items: { type: 'string', enum: images.map((i) => i.id) } },
            },
            required: ['name', 'description', 'values', 'rationale', 'evidenceImageIds'],
          },
        },
      },
      required: ['candidates'],
    },
  });
  const ids = new Set(images.map((i) => i.id));
  return CandidateSchema.parse(res.json).candidates.map((c) => ({
    ...c,
    evidenceImageIds: c.evidenceImageIds.filter((id) => ids.has(id)),
  }));
}

// ---------- model_4 evaluate (P3): r16 + r17 (+ r4, r8) → r18 ----------

export async function evaluateDimensions(
  candidates: CandidateDimension[],
  images: GeneratedImage[],
  graph: ConceptGraph,
): Promise<number[]> {
  const res = await callModel<unknown>({
    model: MODEL_ROLES.model_4_analyst,
    system:
      'You are a strict reviewer of proposed analysis dimensions for a set of generated images. ' +
      'Score each from 0 to 1.',
    prompt:
      `Root prompt: """${graph.root}"""\nExisting dimensions:\n${graphBlock(graph)}\n\nImages:\n${imagesBlock(images)}\n\n` +
      `Candidates:\n${candidates
        .map((c, i) => `${i}. ${c.name} — ${c.description}; values: ${c.values.join(' | ')}; evidence: ${c.evidenceImageIds.join(', ')}`)
        .join('\n')}\n\n` +
      `Score each candidate 0-1 considering: is it visible in the images, are values mutually exclusive and ` +
      `cover the images, is it distinct from existing dimensions, is it informative for auditing the model.`,
    schema: {
      type: 'object',
      properties: {
        scores: {
          type: 'array',
          items: {
            type: 'object',
            properties: { index: { type: 'integer' }, score: { type: 'number' } },
            required: ['index', 'score'],
          },
        },
      },
      required: ['scores'],
    },
  });
  const scores = z.object({ scores: z.array(z.object({ index: z.number(), score: z.number() })) }).parse(res.json).scores;
  return candidates.map((_, i) => {
    const s = scores.find((x) => x.index === i)?.score ?? 0;
    return Math.max(0, Math.min(1, s));
  });
}

// ---------- model_4 generate~ (P5): r1 + r4 + r8 → r23 ----------

export async function suggestPrompts(prompt: string, images: GeneratedImage[], graph: ConceptGraph): Promise<string[]> {
  const res = await callModel<unknown>({
    model: MODEL_ROLES.model_4_analyst,
    system:
      'You help people audit and steer a generative image model. You write alternative prompts that would ' +
      'shift or test the patterns visible in the generated images.',
    prompt:
      `Original prompt: """${prompt}"""\n\nDimensions observed:\n${graphBlock(graph)}\n\nImages:\n${imagesBlock(images)}\n\n` +
      `Write 4 alternative prompts. Each keeps the original intent but changes wording to test or counter a ` +
      `pattern you see (e.g. a default the model falls back to). Return the prompts only.`,
    schema: {
      type: 'object',
      properties: { prompts: { type: 'array', items: { type: 'string' } } },
      required: ['prompts'],
    },
  });
  return z.object({ prompts: z.array(z.string().min(3)).min(1) }).parse(res.json).prompts.slice(0, 6);
}

// ---------- model_5 expand~ (P8): r31 + r32 → r33 ----------

export async function expandNote(note: string, selected: { caption: string; detail: string }[]): Promise<string> {
  const res = await callModel({
    model: MODEL_ROLES.model_5_writer,
    system:
      'You turn an analyst\'s short notes into a clear, factual report paragraph about generated images. ' +
      'You only state what the notes and the provided figures support. Plain text, no markdown headings.',
    prompt:
      `Selected figures:\n${selected.map((s, i) => `[${i + 1}] ${s.caption}\n${s.detail}`).join('\n\n')}\n\n` +
      `Analyst notes:\n"""${note}"""\n\nExpand the notes into 1-3 short paragraphs, referring to the figures by number.`,
  });
  return res.text.trim();
}
