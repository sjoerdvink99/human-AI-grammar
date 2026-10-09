// [model extract]~ : images + predicate_config + extractor_config -> visual_features / holdout_features
import { callModel } from './model.js';

export const DEFAULT_EXTRACTOR_CONFIG = { batchSize: 4, concurrency: 3, model: '', extraInstructions: '' };

/** Prompt for one batch, built only from predicate_config + extractor_config + the images. */
export function buildExtractPrompt(predicates, extractorConfig, imageNames) {
  const lines = predicates.map((p) => {
    const type = p.type === 'boolean' ? 'true or false'
      : p.type === 'count' ? 'a non-negative integer'
      : `exactly one of: ${p.options.join(', ')}`;
    return `- "${p.name}" (${type}): ${p.question}`;
  });
  return [
    'You are a visual feature extractor. Look carefully at each image and answer every predicate for every image.',
    'Predicates:',
    ...lines,
    extractorConfig.extraInstructions ? `Additional instructions: ${extractorConfig.extraInstructions}` : '',
    `Images (refer to each by its file name): ${imageNames.join(', ')}`,
    'Reply with ONLY a JSON object of the form:',
    `{"results": [{"image": "<file name>", "values": {${predicates.map((p) => `"${p.name}": ...`).join(', ')}}}]}`,
    'Include one entry per image, and no prose.',
  ].filter(Boolean).join('\n');
}

/**
 * Validate one model-produced value against its predicate type.
 * @returns {{ok: true, value: any} | {ok: false, error: string}}
 */
export function validateValue(p, raw) {
  if (raw === undefined || raw === null) return { ok: false, error: 'missing' };
  if (p.type === 'boolean') {
    if (typeof raw === 'boolean') return { ok: true, value: raw };
    const s = String(raw).toLowerCase().trim();
    if (['true', 'yes', '1'].includes(s)) return { ok: true, value: true };
    if (['false', 'no', '0'].includes(s)) return { ok: true, value: false };
    return { ok: false, error: `not a boolean: ${raw}` };
  }
  if (p.type === 'count') {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return { ok: true, value: Math.round(n) };
    return { ok: false, error: `not a count: ${raw}` };
  }
  const s = String(raw).trim().toLowerCase();
  const hit = p.options.find((o) => o.toLowerCase() === s);
  return hit ? { ok: true, value: hit } : { ok: false, error: `"${raw}" not in {${p.options.join(', ')}}` };
}

async function pool(items, concurrency, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  });
  await Promise.all(workers);
}

/**
 * @param {{id:string,file:string,path:string}[]} images
 * @param {{name:string,type:string,question:string,options?:string[]}[]} predicates
 * @param {typeof DEFAULT_EXTRACTOR_CONFIG} cfg
 * @param {(id:string, values:Record<string,any>, errors:string[]) => void} onImage
 * @param {(msg:string) => void} onError
 */
export async function extractFeatures(images, predicates, cfg, onImage, onError) {
  const size = Math.max(1, Number(cfg.batchSize) || 4);
  const batches = [];
  for (let i = 0; i < images.length; i += size) batches.push(images.slice(i, i + size));
  await pool(batches, Number(cfg.concurrency) || 1, async (batch) => {
    const prompt = buildExtractPrompt(predicates, cfg, batch.map((b) => b.file));
    let reply;
    try {
      reply = await callModel({ prompt, imagePaths: batch.map((b) => b.path), model: cfg.model || undefined });
    } catch (e) {
      onError(`batch ${batch.map((b) => b.file).join(', ')}: ${e.message}`);
      return;
    }
    const results = Array.isArray(reply?.results) ? reply.results : [];
    for (const im of batch) {
      const r = results.find((x) => String(x.image ?? '').endsWith(im.file) || String(x.image ?? '') === im.id);
      if (!r) { onError(`${im.file}: no result returned`); continue; }
      const values = {}, errors = [];
      for (const p of predicates) {
        const v = validateValue(p, r.values?.[p.name]);
        if (v.ok) values[p.name] = v.value;
        else { values[p.name] = null; errors.push(`${p.name}: ${v.error}`); }
      }
      onImage(im.id, values, errors);
    }
  });
}
