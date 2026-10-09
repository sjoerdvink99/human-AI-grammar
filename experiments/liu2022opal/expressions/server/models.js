// Model roles from the design. Each has its own system prompt and model configuration.
//   model_1 — text model: generate keywords/tones, expand into icons, generate style descriptions
//   model_2 — embedding model: translate text into a numeric vector
//   model_3 — image model: generate an image (SVG) from a prompt
import { callModel, callModelJson } from './llm.js';
import { cleanList, normalize, sanitizeSvg } from './tools.js';
import { EMBEDDING_AXES } from './styles.js';

const MODEL_1 = process.env.MODEL_1 || 'haiku';
const MODEL_2 = process.env.MODEL_2 || 'haiku';
const MODEL_3 = process.env.MODEL_3 || 'sonnet';

const MODEL_1_SYSTEM =
  'You are an assistant to an editorial illustrator. You answer only with a single JSON value, no prose, no code fences.';

// ---------- model_1 ----------

/** P1: article → keywords* + tones* */
export async function extractKeywordsAndTones(article) {
  const prompt = `Read the news article below and help an illustrator find what to draw.

Return JSON: {"keywords": [...], "tones": [...]}
- "keywords": 5 to 10 of the most important concrete subjects of the article (people roles, places, objects, events, concepts), each 1–4 words.
- "tones": 3 to 6 emotional tones or moods the article conveys, each 1–2 words (e.g. "hopeful", "tense").

ARTICLE:
"""
${article}
"""`;
  return callModelJson({ system: MODEL_1_SYSTEM, prompt, model: MODEL_1 }, (v) => ({
    keywords: cleanList(v.keywords, { min: 1, max: 10 }),
    tones: cleanList(v.tones, { min: 1, max: 6, maxLen: 30 }),
  }));
}

/** P2 / P3: keyword or tone → icons* (concrete, drawable objects that symbolise it) */
export async function expandToIcons(item, kind) {
  const what = kind === 'tone'
    ? `the emotional tone "${item}"`
    : `the concept "${item}"`;
  const prompt = `List 6 concrete, easily drawable objects or simple scenes that visually symbolise ${what}.
Each should be something an illustrator can draw as a recognisable icon (1–4 words, no abstractions).

Return JSON: {"icons": [...]}`;
  return callModelJson({ system: MODEL_1_SYSTEM, prompt, model: MODEL_1 }, (v) =>
    cleanList(v.icons, { min: 1, max: 8 }),
  );
}

/** P8: style_description_prompts* → style_descriptions* (one batched call) */
export async function generateStyleDescriptions(catalog, descriptionPrompts) {
  const prompt = `For each numbered request, write a 1–2 sentence description of the art style's visual characteristics: palette, line, texture, composition, mood, and typical subjects.

${descriptionPrompts.map((p, i) => `${i + 1}. ${p}`).join('\n')}

Return JSON: {"descriptions": ["...", "..."]} with exactly ${catalog.length} strings in the same order.`;
  return callModelJson({ system: MODEL_1_SYSTEM, prompt, model: MODEL_1 }, (v) => {
    if (!Array.isArray(v.descriptions) || v.descriptions.length !== catalog.length) {
      throw new Error('wrong number of style descriptions');
    }
    return v.descriptions.map((d) => String(d).trim());
  });
}

// ---------- model_2 ----------

const MODEL_2_SYSTEM =
  'You are a text embedding function. For every input text you output a vector of integer ratings 0-10, one per axis, in axis order. Output only JSON.';

/** P8 / P9 / P10: texts → numeric vectors on fixed semantic axes (normalized) */
export async function embedTexts(texts) {
  const prompt = `AXES (${EMBEDDING_AXES.length}):
${EMBEDDING_AXES.map((a, i) => `${i}. ${a}`).join('\n')}

For each text, rate 0-10 how strongly the text (or the imagery it evokes) has each quality.

TEXTS:
${texts.map((t, i) => `[${i}] ${t}`).join('\n')}

Return JSON: {"vectors": [[...${EMBEDDING_AXES.length} integers...], ...]} with exactly ${texts.length} vectors in order.`;
  return callModelJson({ system: MODEL_2_SYSTEM, prompt, model: MODEL_2 }, (v) => {
    if (!Array.isArray(v.vectors) || v.vectors.length !== texts.length) throw new Error('wrong number of vectors');
    return v.vectors.map((vec) => {
      if (!Array.isArray(vec) || vec.length !== EMBEDDING_AXES.length) throw new Error('wrong vector length');
      return normalize(vec.map((x) => Math.max(0, Math.min(10, Number(x) || 0))));
    });
  });
}

// ---------- model_3 ----------

const MODEL_3_SYSTEM = `You are an image generator that renders illustrations as SVG.
Given a prompt, output exactly one self-contained SVG document (viewBox="0 0 512 512") and nothing else.
Rules: no <script>, no <foreignObject>, no external images or fonts, no text unless the prompt asks for words.
Fill the full canvas with a background. Make the subject clearly recognisable and render the requested style faithfully
through palette, shapes, line quality, and texture (use gradients, patterns and filters when they help).`;

/** P4–7, 11–16: prompt → image (sanitized SVG) */
export async function generateImage(prompt) {
  let lastErr;
  for (let i = 0; i < 2; i++) {
    try {
      const text = await callModel({ system: MODEL_3_SYSTEM, prompt: `Prompt: ${prompt}`, model: MODEL_3 });
      return sanitizeSvg(text);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
