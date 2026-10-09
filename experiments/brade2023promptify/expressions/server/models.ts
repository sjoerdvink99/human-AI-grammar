// Model operations. One prompt per operation; each is typed and its output is validated.
import { callModel } from './llm';
import { AXES, AXIS_COUNT, validateAxisVector } from '../shared/axes';
import type { GenerationSettings, SteeredSubjectQuery } from '../shared/types';
import { sanitizeSvg } from './svg';

const strArray = (min: number, max: number) => ({ type: 'array', items: { type: 'string' }, minItems: min, maxItems: max });

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) { last = e; }
  }
  throw last;
}

function cleanList(items: unknown, min: number, maxLen = 600): string[] {
  if (!Array.isArray(items)) throw new Error('expected a list');
  const seen = new Set<string>();
  const out = items
    .map((s) => String(s ?? '').replace(/\s+/g, ' ').trim().replace(/^(\d+[.)]|[-*•])\s+/, '').replace(/^"(.*)"$/, '$1').trim())
    .filter((s) => s.length > 0 && s.length <= maxLen && !seen.has(s.toLowerCase()) && (seen.add(s.toLowerCase()), true));
  if (out.length < min) throw new Error(`expected at least ${min} usable items`);
  return out;
}

// ---------------------------------------------------------------- model_1: prompt-writing LLM

const MODEL_1_SYSTEM =
  'You are a prompt-writing assistant for text-to-image generation. You write concrete, visual language. Reply only with the requested JSON.';

/** P1 model_1 expand~: subject_query → subject_suggestions* */
export function model1ExpandSubject(subjectQuery: string): Promise<string[]> {
  return withRetry(async () => {
    const out = await callModel<{ suggestions: string[] }>({
      role: 'model_1',
      system: MODEL_1_SYSTEM,
      prompt: subjectQuery,
      schema: { type: 'object', properties: { suggestions: strArray(3, 8) }, required: ['suggestions'] },
    });
    return cleanList(out.suggestions, 3, 300).slice(0, 5);
  });
}

/** P2 model_1 modify~: steered_subject_query → subject_suggestions_2* */
export function model1SteerSubject(q: SteeredSubjectQuery): Promise<string[]> {
  return withRetry(async () => {
    const out = await callModel<{ suggestions: string[] }>({
      role: 'model_1',
      system: MODEL_1_SYSTEM,
      prompt: [
        'Revise the subject descriptions following the steering instruction.',
        'Return 5 new subject descriptions (one sentence, 10–25 words each) that keep the atomic subject,',
        'stay close to the currently chosen subject, apply the steering instruction, and differ from the previous suggestions.',
        'Do not mention art styles, media, artists, cameras or rendering terms.',
        '',
        JSON.stringify(q, null, 2),
      ].join('\n'),
      schema: { type: 'object', properties: { suggestions: strArray(3, 8) }, required: ['suggestions'] },
    });
    return cleanList(out.suggestions, 3, 300).slice(0, 5);
  });
}

/** P5 model_1 expand~: style_queries* → styled_prompts* (one call per query, in parallel) */
export async function model1ExpandStyle(styleQueries: string[]): Promise<string[]> {
  const results = await Promise.allSettled(
    styleQueries.map((q) =>
      withRetry(async () => {
        const out = await callModel<{ prompt: string }>({
          role: 'model_1',
          system: MODEL_1_SYSTEM,
          prompt: q,
          schema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
        });
        return cleanList([out.prompt], 1, 1200)[0];
      }),
    ),
  );
  const prompts = [...new Set(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))];
  if (prompts.length === 0) throw new Error('no styled prompts could be generated');
  return prompts;
}

/** P8 / P14 model_1 modify~: integration_query → image_prompt */
export function model1Integrate(integrationQuery: string, modifier: string): Promise<string> {
  return withRetry(async () => {
    const out = await callModel<{ prompt: string }>({
      role: 'model_1',
      system: MODEL_1_SYSTEM,
      prompt: integrationQuery,
      schema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
    });
    const p = cleanList([out.prompt], 1, 1500)[0];
    // Validation: the integrated keyword (or each of its words) must appear in the result.
    const words = modifier.toLowerCase().split(/[\s-]+/).filter((w) => w.length > 2);
    if (words.length && !words.some((w) => p.toLowerCase().includes(w))) throw new Error('keyword was not integrated');
    return p;
  });
}

// ---------------------------------------------------------------- model_2: text embedder

const AXIS_LIST = AXES.map((a, i) => `${i}. ${a}`).join('\n');

/** P4 / P5 model_2 translate: texts → embeddings (32 axis scores each). */
export async function model2Embed(texts: string[]): Promise<number[][]> {
  return withRetry(async () => {
    const out = await callModel<{ items: { i: number; scores: number[] }[] }>({
      role: 'model_2',
      system:
        'You are a text embedding model for image prompts. For each text, output how strongly it evokes each axis on a 0–10 scale (0 = not at all). Be consistent across items. Reply only with JSON.',
      prompt: `Axes:\n${AXIS_LIST}\n\nTexts:\n${texts.map((t, i) => `${i}: ${t}`).join('\n')}\n\nReturn one item per text with exactly ${AXIS_COUNT} scores in axis order.`,
      schema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: { type: 'object', properties: { i: { type: 'integer' }, scores: { type: 'array', items: { type: 'number' } } }, required: ['i', 'scores'] },
          },
        },
        required: ['items'],
      },
    });
    const byIndex = new Map(out.items.map((it) => [it.i, validateAxisVector(it.scores)]));
    return texts.map((_, i) => {
      const v = byIndex.get(i);
      if (!v) throw new Error(`embedding missing for text ${i}`);
      return v;
    });
  });
}

// ---------------------------------------------------------------- model_3: image generator

const ASPECT = { square: [512, 512], landscape: [768, 512], portrait: [512, 768] } as const;
const DETAIL = { low: 'simple: 10–25 shapes', medium: 'moderately detailed: 30–70 shapes', high: 'richly detailed: 70–150 shapes, gradients and texture' } as const;

/** P8 model_3 generate~: image_prompt + negative_prompt + generation_settings → images* */
export async function model3GenerateImages(imagePrompt: string, negativePrompt: string, settings: GenerationSettings) {
  const [w, h] = ASPECT[settings.aspect];
  const jobs = Array.from({ length: settings.numImages }, (_, i) => settings.seed + i);
  const results = await Promise.allSettled(
    jobs.map((seed) =>
      withRetry(async () => {
        const out = await callModel<{ svg: string }>({
          role: 'model_3',
          system:
            'You are an image generator that paints with SVG. You turn a text-to-image prompt into one finished, full-bleed illustration as a self-contained SVG. Interpret every style keyword visually (palette, texture via filters/gradients, composition, lighting). No text or captions in the image, no scripts, no external references. Reply only with JSON.',
          prompt: [
            `Prompt: ${imagePrompt}`,
            negativePrompt.trim() ? `Negative prompt (must NOT appear): ${negativePrompt}` : '',
            `Canvas: viewBox="0 0 ${w} ${h}" width="${w}" height="${h}", fill the whole canvas with a background.`,
            `Detail: ${DETAIL[settings.detail]}.`,
            `Variation seed: ${seed} — use it to choose your own composition, viewpoint and palette variant so different seeds give visibly different images.`,
          ].filter(Boolean).join('\n'),
          schema: { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] },
          timeoutMs: 240_000,
        });
        return { seed, svg: sanitizeSvg(out.svg) };
      }),
    ),
  );
  const images = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (images.length === 0) {
    const reason = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    throw new Error(`image generation failed: ${reason?.reason?.message ?? 'unknown'}`);
  }
  return images;
}

// ---------------------------------------------------------------- model_4: vision-language matcher

const svgForModel = (svg: string) => (svg.length > 9000 ? svg.slice(0, 9000) + '\n<!-- truncated -->' : svg);

/** P9 model_4 translate: images* → image_embeddings* (same axis space as model_2). */
export async function model4EmbedImages(images: { id: string; svg: string }[]): Promise<Record<string, number[]>> {
  return withRetry(async () => {
    const out = await callModel<{ items: { id: string; scores: number[] }[] }>({
      role: 'model_4',
      system:
        'You are a vision-language embedding model. You look at images given as SVG source, picture how they render, and score how strongly each image shows each axis on a 0–10 scale. Be consistent across images, use the full scale, and make sure images that differ in palette, composition, subject or style get visibly different scores. Reply only with JSON.',
      prompt: `Axes:\n${AXIS_LIST}\n\nImages:\n${images.map((im) => `--- id: ${im.id}\n${svgForModel(im.svg)}`).join('\n')}\n\nReturn one item per image id with exactly ${AXIS_COUNT} scores in axis order.`,
      schema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: { type: 'object', properties: { id: { type: 'string' }, scores: { type: 'array', items: { type: 'number' } } }, required: ['id', 'scores'] },
          },
        },
        required: ['items'],
      },
    });
    const result: Record<string, number[]> = {};
    for (const it of out.items) result[it.id] = validateAxisVector(it.scores);
    for (const im of images) if (!result[im.id]) throw new Error(`embedding missing for image ${im.id}`);
    return result;
  });
}

/** P8 / P13 model_4 match: image_caption(s) + images + modifier_corpus → matched_keywords* (corpus-only). */
export async function model4MatchKeywords(
  items: { id: string; caption: string; svg: string }[],
  corpus: string[],
): Promise<Record<string, string[]>> {
  const corpusSet = new Map(corpus.map((c) => [c.toLowerCase(), c]));
  return withRetry(async () => {
    const out = await callModel<{ items: { id: string; keywords: string[] }[] }>({
      role: 'model_4',
      system:
        'You are a vision-language matching model. For each image (SVG source plus caption) pick the keywords from the given vocabulary that best describe how the image looks — medium, style, lighting, colour, composition, mood. Only use keywords exactly as written in the vocabulary. Reply only with JSON.',
      prompt: `Vocabulary:\n${corpus.join(' | ')}\n\nImages:\n${items
        .map((it) => `--- id: ${it.id}\ncaption: ${it.caption}\n${svgForModel(it.svg)}`)
        .join('\n')}\n\nFor each image return 5–8 matching keywords, best match first.`,
      schema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: { type: 'object', properties: { id: { type: 'string' }, keywords: strArray(1, 12) }, required: ['id', 'keywords'] },
          },
        },
        required: ['items'],
      },
    });
    const result: Record<string, string[]> = {};
    for (const it of out.items) {
      // Enforce the corpus constraint here, not only in the prompt.
      result[it.id] = [...new Set(it.keywords.map((k) => corpusSet.get(k.trim().toLowerCase())).filter((k): k is string => !!k))];
    }
    for (const it of items) if (!result[it.id]?.length) throw new Error(`no corpus keywords matched for ${it.id}`);
    return result;
  });
}

// ---------------------------------------------------------------- model_5: captioner

/** P8 / P13 model_5 generate~: images → image_caption(s) */
export async function model5Caption(images: { id: string; svg: string }[]): Promise<Record<string, string>> {
  return withRetry(async () => {
    const out = await callModel<{ items: { id: string; caption: string }[] }>({
      role: 'model_5',
      system:
        'You are an image captioning model. Images are given as SVG source; picture how each renders and caption what it shows: subject, setting, medium/style, colours and lighting. One or two sentences each. Do not mention SVG, code or shapes. Reply only with JSON.',
      prompt: images.map((im) => `--- id: ${im.id}\n${svgForModel(im.svg)}`).join('\n'),
      schema: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, caption: { type: 'string' } }, required: ['id', 'caption'] } },
        },
        required: ['items'],
      },
    });
    const result: Record<string, string> = {};
    for (const it of out.items) if (it.caption?.trim()) result[it.id] = it.caption.trim();
    for (const im of images) if (!result[im.id]) throw new Error(`caption missing for ${im.id}`);
    return result;
  });
}
