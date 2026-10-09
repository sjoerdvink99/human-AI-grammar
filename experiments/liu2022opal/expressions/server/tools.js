// Deterministic tool steps (tool_1, tool_2) used on the server. Pure functions, unit-tested.
export { composePrompts, composeSubjectPalette, composeGallery, discardImages } from '../public/tools.js';

/** tool_1 compose (process 8): style_catalog → style_description_prompts */
export function composeStyleDescriptionPrompts(catalog) {
  return catalog.map((style) => `Describe the visual characteristics of the "${style}" art style.`);
}

/** tool_1 compose (process 8): style_catalog + style_descriptions → style_knowledge_base */
export function composeStyleKnowledgeBase(catalog, descriptions) {
  if (descriptions.length !== catalog.length) throw new Error('descriptions do not match catalog');
  return catalog.map((name, i) => ({ name, description: descriptions[i] }));
}

export function normalize(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

function mean(vectors) {
  const m = new Array(vectors[0].length).fill(0);
  for (const v of vectors) v.forEach((x, i) => (m[i] += x / vectors.length));
  return m;
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na * nb) || 1);
}

/**
 * tool_2 match (processes 9, 10): rank knowledge base records by cosine similarity between the query
 * embedding and each style embedding, after centering on the knowledge-base mean so shared
 * dimensions don't dominate.
 */
export function matchStyles(knowledgeBase, embeddings, queryEmbedding, k = 8) {
  const m = mean(embeddings);
  const center = (v) => v.map((x, i) => x - m[i]);
  const q = center(queryEmbedding);
  return knowledgeBase
    .map((rec, i) => ({ ...rec, score: Number(cosine(q, center(embeddings[i])).toFixed(3)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Validate & sanitize model_3 output. Returns a safe standalone SVG string or throws. */
export function sanitizeSvg(text) {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('model output contains no <svg> element');
  let svg = m[0];
  if (svg.length > 150000) throw new Error('svg too large');
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/i.test(svg.slice(0, 400))) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 512 512"');
  return svg;
}

/** Validate a list of short strings from model_1. */
export function cleanList(value, { min = 1, max = 12, maxLen = 60 } = {}) {
  if (!Array.isArray(value)) throw new Error('expected a list');
  const seen = new Set();
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const s = raw.trim().replace(/\s+/g, ' ').replace(/^["'#\-*\d.\s]+|["'.]+$/g, '');
    const key = s.toLowerCase();
    if (!s || s.length > maxLen || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  if (out.length < min) throw new Error(`expected at least ${min} items`);
  return out.slice(0, max);
}
