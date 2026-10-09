// Model operations. One prompt per operation, built only from the representations in the preceding state.
// model_1: Kansei word miner · model_2: word embedder · model_3: association & prompt writer
// model_4: design-feature extractor · model_5: image generator (SVG) · model_6: image/text embedder
import type { CarImage, DesignFeature, Feedback, KanseiWord } from '../shared/types.ts';
import { AXES, AXIS_TEXT, checkVector } from './axes.ts';
import { callModel, callModelJson } from './llm.ts';
import { embeddings, mediaPath, readSvg } from './store.ts';

const FAST = process.env.MODEL_FAST ?? 'haiku';
const MAIN = process.env.MODEL_MAIN ?? 'sonnet';

const norm = (w: string) => w.toLowerCase().trim().replace(/[^a-z\- ]/g, '').replace(/\s+/g, ' ');
const isShortTerm = (w: string) => w.length > 1 && w.length < 30 && w.split(' ').length <= 3;

// ---------- P1 model_1 extract ----------
export async function model1Extract(feedback: Feedback[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  const chunks: Feedback[][] = [];
  for (let i = 0; i < feedback.length; i += 30) chunks.push(feedback.slice(i, i + 30));
  await Promise.all(chunks.map(async (chunk) => {
    const res = await callModelJson({
      role: 'model_1 extract', model: MAIN,
      prompt: `You are a Kansei engineering analyst. From each automotive customer review below, extract the Kansei words: adjectives (or very short adjective phrases) that express the customer's feeling or impression of the car's design (e.g. "sporty", "elegant", "cute"). Use the base form as written in the review; do not invent words that are not in the text. Ignore purely factual terms (colors, part names).

Reviews (JSON):
${JSON.stringify(chunk.map((f) => ({ id: f.id, text: f.text })))}

Reply with JSON only: {"<review id>": ["word", ...], ...}`,
    }, (v) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('expected object');
      return v as Record<string, unknown>;
    });
    for (const f of chunk) {
      const words = Array.isArray(res[f.id]) ? (res[f.id] as unknown[]).map((w) => norm(String(w))).filter(isShortTerm) : [];
      // enforce: words must occur in the review text (extraction, not generation)
      out[f.id] = [...new Set(words.filter((w) => f.text.toLowerCase().includes(w.split(' ')[0].slice(0, 5))))];
    }
  }));
  return out;
}

// ---------- P1 model_1 modify~ ----------
export async function model1Modify(words: KanseiWord[]): Promise<KanseiWord[]> {
  const input = words.map((w) => w.word);
  const res = await callModelJson({
    role: 'model_1 modify', model: MAIN,
    prompt: `You are refining a Kansei word list mined from car reviews. Clean it up:
- merge synonyms and inflections into one canonical adjective (e.g. "fast-looking" + "speedy" -> "sporty" only if truly synonymous),
- remove entries that do not describe an emotional or aesthetic impression of a car's design,
- prefer single lowercase adjectives.
Every input word must appear in at most one group's "variants". Do not add words that are not represented by the inputs.

Input words: ${JSON.stringify(input)}

Reply with JSON only: [{"word": "canonical", "variants": ["input word", ...]}, ...]`,
  }, (v) => {
    if (!Array.isArray(v)) throw new Error('expected array');
    return v as { word: string; variants: string[] }[];
  });
  const byWord = new Map(words.map((w) => [w.word, w]));
  const used = new Set<string>();
  const merged = new Map<string, KanseiWord>();
  for (const g of res) {
    const canonical = norm(String(g.word ?? ''));
    const variants = (Array.isArray(g.variants) ? g.variants : []).map((x) => norm(String(x))).filter((x) => byWord.has(x) && !used.has(x));
    if (!canonical || !isShortTerm(canonical) || variants.length === 0) continue; // validation: must derive from inputs
    variants.forEach((x) => used.add(x));
    const prev = merged.get(canonical) ?? { word: canonical, count: 0, feedbackIds: [], variants: [] };
    for (const x of variants) {
      const src = byWord.get(x)!;
      prev.feedbackIds = [...new Set([...prev.feedbackIds, ...src.feedbackIds])];
      prev.variants = [...new Set([...(prev.variants ?? []), x])];
    }
    prev.count = prev.feedbackIds.length;
    merged.set(canonical, prev);
  }
  return [...merged.values()].sort((a, b) => b.count - a.count);
}

// ---------- P2 model_2 translate (word -> SD-scale embedding) ----------
export async function model2Embed(words: string[]): Promise<Record<string, number[]>> {
  const missing = [...new Set(words.map(norm))].filter((w) => !embeddings.get(`word:${w}`));
  for (let i = 0; i < missing.length; i += 40) {
    const batch = missing.slice(i, i + 40);
    const res = await callModelJson({
      role: 'model_2 translate', model: FAST,
      prompt: `Embed each word as an impression of a car design. Rate every word on these ${AXES.length} semantic-differential scales, each from -1 to 1 (0 = neutral or unrelated):
${AXIS_TEXT}

Words: ${JSON.stringify(batch)}

Reply with JSON only: {"<word>": [${AXES.length} numbers], ...}`,
    }, (v) => {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(batch.map((w) => [w, checkVector(o[w])]));
    });
    for (const [w, vec] of Object.entries(res)) embeddings.set(`word:${w}`, vec);
  }
  embeddings.flush();
  return Object.fromEntries(words.map((w) => [norm(w), embeddings.get(`word:${norm(w)}`)!]));
}

// ---------- P2 model_3 expand~ ----------
export async function model3Expand(focus: string, path: string[], related: string[], existing: string[]): Promise<string[]> {
  const res = await callModelJson({
    role: 'model_3 expand', model: MAIN,
    prompt: `A car designer is building a thinking map (mind map) of Kansei words to explore the feeling "${path[0]}".
Current branch from the root: ${path.join(' → ')}
Focus word to expand: "${focus}"
Related words found in customer feedback: ${JSON.stringify(related)}

Suggest 5 new words or short phrases (max 3 words) that a designer would associate with "${focus}" in this context: nuanced feelings, sub-impressions, or design moods that can guide visual design. Use the related feedback words as inspiration but go beyond them. Do not repeat any of: ${JSON.stringify(existing)}.

Reply with JSON only: ["word", ...]`,
  }, (v) => {
    if (!Array.isArray(v)) throw new Error('expected array');
    return v;
  });
  const ex = new Set(existing.map(norm));
  return [...new Set(res.map((w) => norm(String(w))))].filter((w) => isShortTerm(w) && !ex.has(w)).slice(0, 6);
}

// ---------- P3/P5 model_4 extract~ ----------
function imageForModel(img: CarImage): { text: string; paths: string[] } {
  const svg = readSvg(img);
  if (svg) return { text: `The image is given as SVG source (side view of a car, front facing right):\n${svg}`, paths: [] };
  return { text: `The image is the file listed at the end.`, paths: [mediaPath(img.src)] };
}

export async function model4ExtractFeatures(img: CarImage, context: string[]): Promise<Omit<DesignFeature, 'id'>[]> {
  const { text, paths } = imageForModel(img);
  const res = await callModelJson({
    role: 'model_4 extract', model: MAIN, imagePaths: paths,
    prompt: `You are an automotive design analyst. Identify 4-6 distinctive visual design features of this car reference image that a designer could reuse${context.length ? `, paying attention to features that convey: ${context.join(', ')}` : ''}.
${text}

For each feature give the component (e.g. silhouette, roofline, headlights, grille, wheels, color, stance, proportions, trim), a concrete visual description in designer language (shape, proportion, color; at most 25 words; never mention pixels, coordinates or SVG), and the Kansei impression it conveys (1-4 words).
Reply with JSON only: [{"component": "...", "description": "...", "kansei": "..."}, ...]`,
  }, (v) => {
    if (!Array.isArray(v) || v.length === 0) throw new Error('expected non-empty array');
    return v.map((f) => {
      const o = f as Record<string, unknown>;
      if (!o.component || !o.description) throw new Error('feature missing fields');
      return { imageId: img.id, component: String(o.component).slice(0, 40), description: String(o.description).slice(0, 300), kansei: String(o.kansei ?? '').slice(0, 80) };
    });
  });
  return res.slice(0, 6);
}

// ---------- P4 model_3 compose~ ----------
export async function model3ComposePrompt(features: DesignFeature[], kanseiPath: string[]): Promise<string> {
  const text = await callModel({
    role: 'model_3 compose', model: MAIN,
    prompt: `Write one text-to-image prompt (60-110 words) for a new car design concept, side view.
Target feelings (Kansei path from the designer's thinking map): ${kanseiPath.join(' → ')}
Design features to combine:
${features.map((f) => `- ${f.component}: ${f.description} (${f.kansei})`).join('\n')}

Combine the features into a coherent single vehicle, mention body type, proportions, colors and details. Reply with the prompt text only.`,
  });
  return text.trim().replace(/^"|"$/g, '');
}

// ---------- P4/P7 model_5 generate~ ----------
export function sanitizeSvg(raw: string): string {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('no <svg> element');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])(?!#)[^"']*(["'])/gi, '$1#$2');
  if (!/viewBox=/.test(svg)) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 400 240"');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}

export async function model5Generate(prompt: string, n: number): Promise<string[]> {
  const variations = ['a faithful interpretation', 'a bolder, more expressive interpretation', 'a cleaner, more minimal interpretation', 'an unexpected but fitting interpretation'];
  const results = await Promise.allSettled(Array.from({ length: n }, (_, i) => callModel({
    role: 'model_5 generate', model: MAIN, timeoutMs: 300_000,
    prompt: `You are an image generator that renders car design concepts as SVG illustrations.
Render ${variations[i % variations.length]} of this prompt as a side-view car illustration (front of the car facing right):

"${prompt}"

Requirements: a single standalone <svg> element with xmlns and viewBox="0 0 400 240", a light background rect, the car resting on a ground line around y=200, wheels, windows, lights; use gradients and paths for a polished look. No text, no scripts, no external references. Reply with the SVG only.`,
  }).then(sanitizeSvg)));
  const ok = results.filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled').map((r) => r.value);
  if (!ok.length) throw new Error(`model_5 generate failed: ${(results[0] as PromiseRejectedResult).reason?.message}`);
  return ok;
}

// ---------- P6/P7 model_6 translate (image/text -> shared SD-scale embedding) ----------
export async function model6EmbedImages(items: { key: string; img?: CarImage; svg?: string }[], context = '', batchSize = 8): Promise<Record<string, number[]>> {
  const missing = items.filter((it) => !embeddings.get(it.key));
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const paths: string[] = [];
    const blocks = batch.map((it, j) => {
      const svg = it.svg ?? (it.img ? readSvg(it.img) : null);
      if (svg) return `### image ${j}\n${svg}`;
      paths.push(mediaPath(it.img!.src));
      return `### image ${j}\n(raster file: ${mediaPath(it.img!.src)})`;
    });
    const res = await callModelJson({
      role: 'model_6 translate', model: MAIN, imagePaths: paths,
      prompt: `Embed each car image by the visual impression it gives. Rate each image on these ${AXES.length} semantic-differential scales from -1 to 1:
${AXIS_TEXT}
${context}
${blocks.join('\n\n')}

Reply with JSON only: {"0": [${AXES.length} numbers], "1": [...], ...} with one entry per image index.`,
    }, (v) => {
      const o = v as Record<string, unknown>;
      return batch.map((_, j) => checkVector(o[String(j)]));
    });
    batch.forEach((it, j) => embeddings.set(it.key, res[j]));
  }
  embeddings.flush();
  return Object.fromEntries(items.map((it) => [it.key, embeddings.get(it.key)!]));
}

export async function model6EmbedText(text: string): Promise<number[]> {
  const key = `text:${norm(text)}`;
  if (!embeddings.get(key)) {
    const v = await callModelJson({
      role: 'model_6 translate', model: MAIN,
      prompt: `Embed the phrase "${text}" as the visual impression of a car design it describes. Rate it on these ${AXES.length} semantic-differential scales from -1 to 1:
${AXIS_TEXT}
Reply with JSON only: [${AXES.length} numbers]`,
    }, checkVector);
    embeddings.set(key, v);
    embeddings.flush();
  }
  return embeddings.get(key)!;
}
