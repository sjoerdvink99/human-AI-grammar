// Process 1 (Extract and organize reference elements), server-side steps up to tool_2.
import type { Caption, ImagePatch, ReferenceAnalysis, ReferenceImage, Segment } from '../shared/types.ts';
import { callModel } from './model.ts';
import { tool1Decompose, tool2Extract } from './tools.ts';
import type { StepTracker } from './jobs.ts';
import { cleanKeywords } from './validate.ts';

/** model_1 translate~: caption the whole image and each of its nine regions. */
export async function model1Caption(imagePath: string, patches: ImagePatch[]): Promise<Caption[]> {
  const regions = ['whole', ...patches.map((p) => p.region)];
  const files = [imagePath, ...patches.map((p) => p.path)];
  const prompt =
    `Caption ${files.length} images. The first is a whole reference image; the others are its nine grid regions, named: ` +
    `${patches.map((p) => p.region).join(', ')}. Return one caption per image, with "region" set to ` +
    `"whole" for the first image and to the region name for the others.`;
  return callModel(
    {
      role: 'model_1',
      prompt,
      images: files,
      schema: {
        type: 'object',
        properties: {
          captions: {
            type: 'array',
            items: { type: 'object', properties: { region: { type: 'string' }, text: { type: 'string' } }, required: ['region', 'text'] },
          },
        },
        required: ['captions'],
      },
    },
    (raw) => {
      const caps: Caption[] = (raw.captions ?? []).filter(
        (c: Caption) => regions.includes(c.region) && typeof c.text === 'string' && c.text.trim(),
      );
      if (!caps.some((c) => c.region === 'whole') || caps.length < 5) throw new Error('model_1: too few valid captions');
      return regions.flatMap((r) => caps.filter((c) => c.region === r).slice(0, 1));
    },
  );
}

/** model_2 extract: conceptual keywords from the captions. */
export async function model2ExtractKeywords(captions: Caption[]): Promise<string[]> {
  const prompt =
    'From these captions of a reference image (whole image and its regions), extract 8 to 15 conceptual keywords a graphic designer ' +
    'could reuse: concrete objects, motifs, styles, moods, colors-as-concepts, and abstract concepts. Avoid duplicates and generic words ' +
    '(like "image" or "region").\n\n' +
    captions.map((c) => `[${c.region}] ${c.text}`).join('\n');
  return callModel(
    {
      role: 'model_2',
      prompt,
      schema: { type: 'object', properties: { keywords: { type: 'array', items: { type: 'string' } } }, required: ['keywords'] },
    },
    (raw) => {
      const kws = cleanKeywords(raw.keywords).slice(0, 15);
      if (kws.length < 3) throw new Error('model_2: too few keywords');
      return kws;
    },
  );
}

/** model_3 extract: segments of prominent objects (box-level). */
export async function model3Segment(imagePath: string): Promise<Segment[]> {
  const prompt =
    'Find the prominent objects or visual elements in this image (between 2 and 8). For each, give a short label, a bounding box ' +
    '{x, y, w, h} normalized to 0..1, and a prominence score 0..1 (how visually dominant it is).';
  return callModel(
    {
      role: 'model_3',
      prompt,
      images: [imagePath],
      schema: {
        type: 'object',
        properties: {
          segments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                box: {
                  type: 'object',
                  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
                  required: ['x', 'y', 'w', 'h'],
                },
                prominence: { type: 'number' },
              },
              required: ['label', 'box', 'prominence'],
            },
          },
        },
        required: ['segments'],
      },
    },
    (raw) => {
      const segs: Segment[] = (raw.segments ?? []).filter(
        (s: Segment) =>
          s?.label && s.box && [s.box.x, s.box.y, s.box.w, s.box.h].every((v) => Number.isFinite(v)) && s.box.w > 0 && s.box.h > 0,
      );
      // Accept percentage coordinates by rescaling.
      for (const s of segs) {
        if ([s.box.x, s.box.y, s.box.w, s.box.h].some((v) => v > 1.5)) {
          s.box = { x: s.box.x / 100, y: s.box.y / 100, w: s.box.w / 100, h: s.box.h / 100 };
        }
        s.prominence = Math.min(Math.max(Number(s.prominence) || 0.5, 0), 1);
      }
      if (!segs.length) throw new Error('model_3: no segments');
      return segs;
    },
  );
}

export async function runProcess1(reference: ReferenceImage, imagePath: string, track: StepTracker): Promise<ReferenceAnalysis> {
  const urlPrefix = reference.url.slice(0, reference.url.lastIndexOf('/'));
  const patches = await track('tool_1 decompose', () => tool1Decompose(imagePath, urlPrefix));
  // model_3 only needs the reference image, so it runs alongside the caption → keyword chain.
  const segmentsP = track('model_3 extract', () => model3Segment(imagePath));
  const captions = await track('model_1 translate', () => model1Caption(imagePath, patches));
  const keywords = await track('model_2 extract', () => model2ExtractKeywords(captions));
  const segments = await segmentsP;
  const arrangement = await track('tool_2 extract', async () =>
    tool2Extract(segments, reference.id, reference.width / reference.height),
  );
  return { reference, patches, captions, keywords, segments, arrangement };
}
