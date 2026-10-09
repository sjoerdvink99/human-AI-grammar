// [model extract]~: a pre-trained vision model turns images into visual predicates (visual_features).
// The model sees predicate_config (vocabulary) and extractor_config; its output is validated so that
// only predicates from the user's vocabulary, referring to existing objects, reach the rule learner.
import { callModel } from './model.js';
import { norm } from './rules.js';

const SCHEMA = {
  type: 'object',
  properties: {
    images: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          objects: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                type: { type: 'string' },
                attributes: { type: 'array', items: { type: 'string' } },
              },
              required: ['id', 'type'],
            },
          },
          relations: {
            type: 'array',
            items: {
              type: 'object',
              properties: { subject: { type: 'string' }, predicate: { type: 'string' }, object: { type: 'string' } },
              required: ['subject', 'predicate', 'object'],
            },
          },
          scene: { type: 'array', items: { type: 'string' } },
        },
        required: ['file', 'objects'],
      },
    },
  },
  required: ['images'],
};

const listTerms = (xs) =>
  xs.length ? xs.map((t) => `  - ${norm(t.name)}${t.description ? `: ${t.description}` : ''}`).join('\n') : '  (none)';

export function buildPrompt(files, pc, ec) {
  return [
    'You are the visual predicate extractor of an image labeling system.',
    `Use the Read tool to look at each of these image files (paths relative to the current directory):`,
    files.map((f) => `  - ${f}`).join('\n'),
    '',
    'For every image, report what is visibly present using ONLY the vocabulary below. Do not invent other terms.',
    'Object types (each detected object gets a short id such as o1, o2 that is unique within its image):',
    listTerms(pc.objectTypes ?? []),
    ec.extractAttributes ? `Object attributes (list all that apply to an object):\n${listTerms(pc.attributes ?? [])}` : '',
    ec.extractRelations
      ? `Spatial relations between two objects (subject predicate object, using object ids; include every relation that holds):\n${listTerms(pc.relations ?? [])}`
      : '',
    ec.extractScene ? `Scene-level attributes (whole image):\n${listTerms(pc.sceneAttributes ?? [])}` : '',
    ec.notes ? `Additional instructions: ${ec.notes}` : '',
    'Do not classify the images; only describe objects, attributes, relations and scene attributes.',
    'Return one entry per image with "file" equal to the path given above.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Keep only vocabulary terms; drop relations whose ids do not exist. */
export function validateFeatures(raw, pc, ec) {
  const types = new Set((pc.objectTypes ?? []).map((t) => norm(t.name)));
  const attrs = new Set((pc.attributes ?? []).map((t) => norm(t.name)));
  const rels = new Set((pc.relations ?? []).map((t) => norm(t.name)));
  const scene = new Set((pc.sceneAttributes ?? []).map((t) => norm(t.name)));
  const fit = (term, set) => {
    const n = norm(term);
    if (set.has(n)) return n;
    if (n.endsWith('s') && set.has(n.slice(0, -1))) return n.slice(0, -1);
    return null;
  };
  const objects = [];
  const ids = new Set();
  for (const o of raw?.objects ?? []) {
    const type = fit(o.type, types);
    if (!type) continue;
    let id = norm(o.id) || `o${objects.length + 1}`;
    while (ids.has(id)) id += '_';
    ids.add(id);
    const attributes = ec.extractAttributes ? [...new Set((o.attributes ?? []).map((a) => fit(a, attrs)).filter(Boolean))] : [];
    objects.push({ id, type, attributes, _rawId: o.id });
  }
  const idMap = new Map(objects.map((o) => [String(o._rawId), o.id]));
  objects.forEach((o) => delete o._rawId);
  const relations = [];
  const seen = new Set();
  if (ec.extractRelations)
    for (const r of raw?.relations ?? []) {
      const p = fit(r.predicate, rels);
      const s = idMap.get(String(r.subject)), o = idMap.get(String(r.object));
      if (!p || !s || !o || s === o) continue;
      const k = `${s}|${p}|${o}`;
      if (seen.has(k)) continue;
      seen.add(k);
      relations.push({ subject: s, predicate: p, object: o });
    }
  const sceneOut = ec.extractScene ? [...new Set((raw?.scene ?? []).map((s) => fit(s, scene)).filter(Boolean))] : [];
  return { objects, relations, scene: sceneOut };
}

/**
 * @param {Array<{id:string, path:string}>} items  path relative to cwd
 * @returns {Promise<Record<string, object>>} visual_features by image id
 */
export async function extractFeatures(items, { cwd, predicateConfig, extractorConfig, onProgress = () => {}, onError = () => {}, onResult = () => {} }) {
  const ec = extractorConfig;
  const batchSize = Math.max(1, ec.batchSize ?? 4);
  const batches = [];
  for (let i = 0; i < items.length; i += batchSize) batches.push(items.slice(i, i + batchSize));
  const result = {};
  let done = 0;

  const runBatch = async (batch, attempt = 0) => {
    const files = batch.map((b) => b.path);
    try {
      const { output } = await callModel({
        prompt: buildPrompt(files, predicateConfig, ec),
        schema: SCHEMA,
        model: ec.model,
        cwd,
        tools: ['Read'],
      });
      const byFile = new Map((output.images ?? []).map((im) => [String(im.file).replace(/^\.\//, ''), im]));
      const missing = [];
      for (const b of batch) {
        const raw = byFile.get(b.path) ?? byFile.get(b.path.split('/').pop());
        if (raw) { result[b.id] = validateFeatures(raw, predicateConfig, ec); onResult(b.id, result[b.id]); }
        else missing.push(b);
      }
      if (missing.length && attempt < 1) return runBatch(missing, attempt + 1);
      for (const m of missing) onError(m.id, 'model returned no entry');
    } catch (e) {
      if (attempt < 1) return runBatch(batch, attempt + 1);
      for (const b of batch) onError(b.id, e.message);
    }
  };

  const queue = [...batches];
  const workers = Array.from({ length: Math.max(1, ec.concurrency ?? 3) }, async () => {
    while (queue.length) {
      const b = queue.shift();
      await runBatch(b);
      done += b.length;
      onProgress(done, items.length);
    }
  });
  await Promise.all(workers);
  return result;
}
