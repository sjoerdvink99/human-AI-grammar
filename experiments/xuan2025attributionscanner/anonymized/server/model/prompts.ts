// One prompt per model operation.
import { GRID, type RawConcepts } from '../types.ts';
import { callModel } from './provider.ts';

const clamp01 = (x: unknown) => {
  const n = Number(x);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
};

/**
 * Backbone of [model extract]: Claude (vision) reads images and reports, for each concept of the
 * fixed vocabulary, an activation in [0,1] and a 4×4 grid of where in the image it appears.
 */
export async function extractConceptsBatch(
  files: { key: string; path: string }[],
  concepts: string[],
  cwd: string,
): Promise<Record<string, RawConcepts>> {
  const K = concepts.length;
  const prompt = `You are the visual feature-extraction backbone of an image classifier.
Use the Read tool to open each of these image files:
${files.map((f) => `- ${f.path}`).join('\n')}

For EVERY image, rate each of these ${K} visual concepts (index: name):
${concepts.map((c, i) => `${i}: ${c}`).join('\n')}

For each concept give:
- "a": how strongly the concept is present in the whole image, 0.0 to 1.0
- "g": a ${GRID}x${GRID} grid (array of ${GRID * GRID} numbers, row-major, top-left first) giving how strongly the concept is present in each cell, 0.0 to 1.0.
Background concepts cover every background cell they appear in; object concepts cover only the cells the object occupies.

Respond with ONLY a JSON object, no prose:
{"images":[{"file":"<file name exactly as given>","concepts":[{"a":0.0,"g":[${Array(GRID * GRID).fill(0).join(',')}]}, ... ${K} entries in index order]}]}`;

  return callModel({ prompt, imageFiles: files.map((f) => f.path), cwd, timeoutMs: 300_000 }, (raw) => {
    const out: Record<string, RawConcepts> = {};
    const list = (raw as { images?: unknown[] }).images;
    if (!Array.isArray(list)) throw new Error('extract: missing images[]');
    for (const f of files) {
      const base = f.path.split('/').pop()!;
      const item = list.find((x) => {
        const name = String((x as { file?: string }).file ?? '');
        return name === f.path || name.endsWith(base);
      }) as { concepts?: { a?: unknown; g?: unknown[] }[] } | undefined;
      if (!item || !Array.isArray(item.concepts) || item.concepts.length !== K)
        throw new Error(`extract: bad or missing entry for ${base}`);
      if (item.concepts.some((c) => typeof c?.a !== 'number' || !Array.isArray(c.g) || c.g.length !== GRID * GRID))
        throw new Error(`extract: malformed concept entry for ${base}`);
      out[f.key] = {
        activations: item.concepts.map((c) => clamp01(c.a)),
        grids: item.concepts.map((c) => {
          const g = Array.isArray(c.g) ? c.g.map(clamp01) : [];
          while (g.length < GRID * GRID) g.push(0);
          return g.slice(0, GRID * GRID);
        }),
      };
    }
    return out;
  });
}

/**
 * [model assign]: Claude classifies images from their weighted concept features only (concept
 * bottleneck), learning the mapping in-context from labelled reference examples.
 */
export async function assignBatch(
  classes: string[],
  concepts: string[],
  examples: { features: number[]; label: string }[],
  queries: { id: string; features: number[] }[],
): Promise<Record<string, { label: string; confidence: number }>> {
  const fmt = (f: number[]) => concepts.map((c, i) => `${c}=${f[i].toFixed(2)}`).join('; ');
  const prompt = `You are the classification head of an image classifier. You never see images, only concept features (0 = absent, 1 = strongly present; features may be down-weighted by the model).
Classes: ${classes.join(', ')}.

Learn the mapping from features to classes ONLY from these labelled training examples; do not use outside knowledge about what the concept names mean:
${examples.map((e, i) => `T${i}: ${fmt(e.features)} => ${e.label}`).join('\n')}

Classify each query:
${queries.map((q) => `${q.id}: ${fmt(q.features)}`).join('\n')}

Respond with ONLY JSON, no prose:
{"predictions":[{"id":"<query id>","label":"<one of: ${classes.join(' | ')}>","confidence":<0.0-1.0>}]}`;

  return callModel({ prompt }, (raw) => {
    const list = (raw as { predictions?: { id?: string; label?: string; confidence?: unknown }[] }).predictions;
    if (!Array.isArray(list)) throw new Error('assign: missing predictions[]');
    const out: Record<string, { label: string; confidence: number }> = {};
    for (const q of queries) {
      const p = list.find((x) => x.id === q.id);
      if (!p || !classes.includes(String(p.label))) throw new Error(`assign: invalid prediction for ${q.id}`);
      out[q.id] = { label: String(p.label), confidence: clamp01(p.confidence) };
    }
    return out;
  });
}
