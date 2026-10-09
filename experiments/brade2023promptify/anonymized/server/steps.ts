/** Model operations from the design. One prompt per operation; each takes only what its preceding state holds. */
import { callModel } from './model.js';
import { AXES } from '../shared/axes.js';
import { asStringArray, asVectors, restrictToVocabulary, sanitizeSvg, describeSettings, type RevisionRequest } from './tools.js';
import type { GenSettings } from '../shared/types.js';

const JSON_ONLY = 'You are a component inside an application. Reply with a single JSON value and nothing else.';

// P1: [model_1 expand]~  r2 -> r3*
export function expandIdeas(ideationPrompt: string): Promise<string[]> {
  return callModel('model_1', `${JSON_ONLY} You are a creative director brainstorming illustration subjects.`,
    ideationPrompt, (v) => asStringArray(v, 'ideas', 3).slice(0, 12));
}

// P2: [model_1 modify]~  r7 -> r3_2
export function reviseIdeas(req: RevisionRequest): Promise<string[]> {
  return callModel('model_1', `${JSON_ONLY} You are a creative director revising a list of illustration subjects.`,
    `Revision request (JSON):\n${JSON.stringify(req, null, 2)}\n\n` +
    `Revise the list of ideas according to the feedback. Keep ideas that already satisfy it, replace or rewrite the others. ` +
    `Return about ${req.ideas.length} ideas, each at most 12 words, as JSON: {"ideas": [...]}`,
    (v) => asStringArray(v, 'ideas', 1).slice(0, 12));
}

const AXES_TEXT = AXES.map((a, i) => `${i}. ${a}`).join('\n');

// P4/P5: [model_2 translate]  text* -> numeric*
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const BATCH = 20;
  const batches: Promise<number[][]>[] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const chunk = texts.slice(i, i + BATCH);
    batches.push(callModel('model_2',
      `${JSON_ONLY} You are a text embedding model that maps image descriptions onto fixed interpretable axes.`,
      `Axes:\n${AXES_TEXT}\n\nFor each text below, give ${AXES.length} numbers in [0,1], one per axis in order, saying how strongly an image described by the text would show that axis.\n\n` +
      chunk.map((t, j) => `[${j}] ${t}`).join('\n') +
      `\n\nReturn JSON: {"vectors": [[...${AXES.length} numbers], ...]} with exactly ${chunk.length} rows in input order.`,
      (v) => asVectors(v, chunk.length, AXES.length)));
  }
  return (await Promise.all(batches)).flat();
}

// P5: [model_1 expand]~  r14* -> r15*
export function expandPrompts(requests: string[], guidelines: string[]): Promise<string[]> {
  return callModel('model_1',
    `${JSON_ONLY} You write prompts for an image generator. Follow these guidelines:\n- ${guidelines.join('\n- ')}`,
    requests.map((r, i) => `Request ${i + 1}:\n${r}`).join('\n\n') +
    `\n\nWrite one image prompt per request. Return JSON: {"prompts": [...]} with exactly ${requests.length} strings.`,
    (v) => {
      const p = asStringArray(v, 'prompts', 1);
      if (p.length !== requests.length) throw new Error('prompt count mismatch');
      return p;
    });
}

// P8: [model_3 generate]~  r16+r19+r20 -> r21*  (one call per image; images are SVG)
export function generateImage(prompt: string, negative: string, settings: GenSettings, variant: number): Promise<string> {
  return callModel('model_3',
    `${JSON_ONLY} You are an image generator that renders images as standalone SVG. ` +
    `Always produce a square SVG with viewBox="0 0 256 256", no text elements unless the prompt asks for text, no scripts, no external references. ` +
    `Use at most ~60 shapes and keep the SVG under 8000 characters.`,
    `Image prompt: ${prompt}\n` + (negative ? `Avoid: ${negative}\n` : '') + `${describeSettings(settings)}\n` +
    `This is variation #${variant + 1}; make a composition distinct from other variations (different layout, viewpoint or palette within the prompt).\n` +
    `Return JSON: {"svg": "<svg ...>...</svg>"}`,
    (v) => sanitizeSvg((v as { svg?: unknown })?.svg));
}

const svgBlock = (items: { id: string; svg: string }[]) =>
  items.map((it, i) => `<image index="${i}">\n${it.svg}\n</image>`).join('\n');

// P8/P13: [model_5 generate]~  image(s) -> caption(s)
export async function captionImages(items: { id: string; svg: string }[]): Promise<string[]> {
  const BATCH = 6;
  const out: Promise<string[]>[] = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const chunk = items.slice(i, i + BATCH);
    out.push(callModel('model_5',
      `${JSON_ONLY} You are an image captioning model. You are given images as SVG source; describe what the rendered image looks like.`,
      `${svgBlock(chunk)}\n\nWrite one caption (one sentence, 10-25 words) per image describing subject, colors, style and composition as a viewer would see it. ` +
      `Return JSON: {"captions": [...]} with exactly ${chunk.length} strings in order.`,
      (v) => {
        const c = asStringArray(v, 'captions', chunk.length);
        return c.slice(0, chunk.length);
      }));
  }
  return (await Promise.all(out)).flat();
}

// P8/P13: [model_4 match]  image(s)+caption(s) x r17* -> keywords*
export async function matchKeywords(items: { id: string; svg: string; caption: string }[], vocabulary: string[]): Promise<string[][]> {
  const BATCH = 6;
  const out: Promise<string[][]>[] = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const chunk = items.slice(i, i + BATCH);
    out.push(callModel('model_4',
      `${JSON_ONLY} You are an image-text matching model. Score how well each vocabulary term matches each image.`,
      `Vocabulary: ${JSON.stringify(vocabulary)}\n\n` +
      chunk.map((it, j) => `<image index="${j}" caption="${it.caption.replace(/"/g, "'")}">\n${it.svg}\n</image>`).join('\n') +
      `\n\nFor each image, list the 4-8 vocabulary terms that best match it, best first, copied exactly from the vocabulary. ` +
      `Return JSON: {"matches": [[...], ...]} with exactly ${chunk.length} lists in order.`,
      (v) => {
        const m = (v as { matches?: unknown })?.matches;
        if (!Array.isArray(m) || m.length !== chunk.length) throw new Error('matches count mismatch');
        return m.map((k) => restrictToVocabulary(k, vocabulary));
      }));
  }
  return (await Promise.all(out)).flat();
}

// P9: [model_4 translate]  r21* -> r28*
export async function embedImages(items: { id: string; svg: string }[]): Promise<number[][]> {
  const BATCH = 6;
  const out: Promise<number[][]>[] = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const chunk = items.slice(i, i + BATCH);
    out.push(callModel('model_4',
      `${JSON_ONLY} You are an image embedding model that maps images (given as SVG source) onto fixed interpretable axes.`,
      `Axes:\n${AXES_TEXT}\n\n${svgBlock(chunk)}\n\nFor each image, give ${AXES.length} numbers in [0,1], one per axis in order, for how strongly the rendered image shows that axis. ` +
      `Return JSON: {"vectors": [[...], ...]} with exactly ${chunk.length} rows in order.`,
      (v) => asVectors(v, chunk.length, AXES.length)));
  }
  return (await Promise.all(out)).flat();
}

// P8 & P14: [model_1 modify]~  r27 -> r16 / r44 -> r16_4
export function rewritePrompt(request: string, guidelines: string[]): Promise<string> {
  return callModel('model_1',
    `${JSON_ONLY} You rewrite prompts for an image generator. Follow these guidelines:\n- ${guidelines.join('\n- ')}`,
    `${request}\n\nReturn JSON: {"prompt": "..."}`,
    (v) => {
      const p = String((v as { prompt?: unknown })?.prompt ?? '').trim();
      if (!p) throw new Error('empty prompt');
      return p;
    });
}
