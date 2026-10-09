// One function per [model …] operation in design.json. Each prompt is built only from the
// representations present in the state that precedes the operation.
import { callModel } from './model.js';
import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { extractRasters, restoreRasters, normalizeSvg, viewBoxOf } from './svg.js';

export const FACETS = ['subject', 'style', 'palette', 'composition', 'typography', 'mood'];
export const CHECK_VERDICTS = ['preserved', 'changed', 'lost'];
export const FIT_LABELS = ['strong fit', 'partial fit', 'poor fit'];

const MAX_SVG_PROMPT = 60000;

function svgForPrompt(svg, prefix) {
  const { svg: stripped, images } = extractRasters(svg, prefix);
  const text = stripped.length > MAX_SVG_PROMPT ? stripped.slice(0, MAX_SVG_PROMPT) + '\n<!-- truncated -->' : stripped;
  return { text, images };
}

function ratingsText(ratings) {
  return ratings.map((r, i) => `${i + 1}. [${r.facet}] ${r.value} — importance ${r.importance}/5`).join('\n');
}

// ---------------------------------------------------------------- P1: [model extract]
// (r1 brief) + (r2 sourceImage) -> (r3 attributes: label categorical)*
export async function extractAttributes({ brief, sourceImage }) {
  const { text, images } = svgForPrompt(sourceImage, 'SRC');
  const schema = {
    type: 'object',
    properties: {
      attributes: {
        type: 'array', minItems: 3, maxItems: 10,
        items: {
          type: 'object',
          properties: { facet: { type: 'string', enum: FACETS }, value: { type: 'string', maxLength: 40 } },
          required: ['facet', 'value'],
        },
      },
    },
    required: ['attributes'],
  };
  const out = await callModel({
    system: 'You are a visual design analyst. You read an image (given as SVG, possibly with embedded raster layers) and name its salient design attributes as short categorical labels.',
    prompt: `Design brief:\n${brief}\n\nImage (SVG):\n${text}\n\nList 5–8 design attributes of this image that matter for the brief. Each attribute has a facet (${FACETS.join(', ')}) and a short value of 1–4 words (e.g. facet "palette", value "warm oranges").`,
    schema, images,
  });
  const seen = new Set();
  const attributes = (out.attributes || [])
    .filter(a => FACETS.includes(a.facet) && typeof a.value === 'string' && a.value.trim())
    .map(a => ({ facet: a.facet, value: a.value.trim().slice(0, 40) }))
    .filter(a => { const k = a.facet + '|' + a.value.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  if (!attributes.length) throw new Error('The model returned no valid attributes');
  return attributes;
}

// ------------------------------------------------------------ P1/P2: [model modify]~
// P1: r1 + r2 + r4* + r5 region + r6 editRequest -> r7_1
// P2: r1 + r4* + r7_n + r10 refineRequest        -> r7_(n+1)
export async function modifyDesign({ brief, ratings, baseSvg, region, request }) {
  const { text, images } = svgForPrompt(baseSvg, 'BASE');
  const vb = viewBoxOf(baseSvg);
  const regionText = region
    ? `\nSelected region (viewBox units): x=${r(region.x)}, y=${r(region.y)}, width=${r(region.width)}, height=${r(region.height)}.\nConfine the change to this region: elements outside it must stay as they are.`
    : '\nThe request applies to the whole image.';
  const rasterNote = images.length
    ? `\nThe SVG embeds raster layers written as href="raster:NAME". Keep those <image> elements and their href values exactly as written; you cannot change raster pixels, so make the edit with vector elements layered above (shapes, gradients, masks, text).`
    : '';
  const schema = {
    type: 'object',
    properties: {
      svg: { type: 'string', description: 'the complete edited SVG document' },
      summary: { type: 'string', description: 'one sentence describing what was changed' },
    },
    required: ['svg', 'summary'],
  };
  const system = 'You are a careful SVG illustrator. You edit an existing SVG to satisfy a request while keeping the attributes the designer rated as important. You always return one complete, valid, standalone SVG document with the same viewBox, no scripts, no external references.';
  let prompt = `Design brief:\n${brief}\n\nDesign attributes and how important the designer says it is to keep each (1 = free to change, 5 = must keep):\n${ratingsText(ratings)}\n\nCurrent image (viewBox ${vb.x} ${vb.y} ${vb.width} ${vb.height}):\n${text}\n${regionText}${rasterNote}\n\nEdit request:\n${request}\n\nReturn the full edited SVG.`;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel({ system, prompt, schema, images });
    try {
      const svg = normalizeSvg(restoreRasters(String(out.svg || ''), images));
      return { svg, summary: String(out.summary || '').slice(0, 400) };
    } catch (e) {
      lastErr = e;
      logRejected(e.message, out.svg);
      prompt += `\n\nYour previous answer was rejected: ${e.message}. Return a complete valid SVG this time.`;
    }
  }
  throw new Error('The model did not return a valid SVG: ' + lastErr.message);
}
function logRejected(reason, svg) {
  const file = path.join(process.env.DATA_DIR || 'data', 'rejected-outputs.log');
  appendFile(file, `--- ${new Date().toISOString()} ${reason}\n${String(svg).slice(-2000)}\n`).catch(() => {});
}
const r = n => Math.round(n * 10) / 10;

// ---------------------------------------------------------------- [model evaluate]
// r1 + r4* + r7 -> (r8 checks: evaluation categorical)*
export async function checkDesign({ brief, ratings, svg }) {
  const { text, images } = svgForPrompt(svg, 'DES');
  const schema = {
    type: 'object',
    properties: {
      checks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer', description: '1-based number of the attribute' },
            verdict: { type: 'string', enum: CHECK_VERDICTS },
            reason: { type: 'string', maxLength: 160 },
          },
          required: ['index', 'verdict', 'reason'],
        },
      },
    },
    required: ['checks'],
  };
  const out = await callModel({
    system: 'You are a strict design reviewer. For each listed attribute you judge whether the image still shows it: "preserved" (clearly still there), "changed" (still recognisable but altered), or "lost" (no longer present).',
    prompt: `Design brief:\n${brief}\n\nAttributes with the designer's importance (1–5):\n${ratingsText(ratings)}\n\nImage (SVG):\n${text}\n\nGive exactly one verdict per attribute, numbered as above.`,
    schema, images,
  });
  const byIndex = new Map((out.checks || []).filter(c => CHECK_VERDICTS.includes(c.verdict)).map(c => [c.index, c]));
  return ratings.map((rt, i) => {
    const c = byIndex.get(i + 1);
    return { facet: rt.facet, value: rt.value, importance: rt.importance,
      verdict: c ? c.verdict : null, reason: c ? String(c.reason).slice(0, 160) : 'No verdict returned by the model' , missing: !c };
  });
}

// ---------------------------------------------------------------- [model generate]~
// r1 + r4* + r7 + r8* -> (r9 suggestions: artifact language)*
export async function suggestEdits({ brief, ratings, svg, checks }) {
  const { text, images } = svgForPrompt(svg, 'DES');
  const schema = {
    type: 'object',
    properties: { suggestions: { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string', maxLength: 200 } } },
    required: ['suggestions'],
  };
  const checkText = checks.map(c => `- [${c.facet}] ${c.value} (importance ${c.importance}/5): ${c.verdict} — ${c.reason}`).join('\n');
  const out = await callModel({
    system: 'You are a design collaborator who proposes concrete next edits. Each suggestion is one imperative sentence that could be given directly as an edit instruction.',
    prompt: `Design brief:\n${brief}\n\nAttributes and importance:\n${ratingsText(ratings)}\n\nAttribute check of the current image:\n${checkText}\n\nCurrent image (SVG):\n${text}\n\nPropose 3–5 next edits that move the image closer to the brief, prioritising restoring important attributes that were changed or lost.`,
    schema, images,
  });
  const suggestions = (out.suggestions || []).map(s => String(s).trim()).filter(Boolean).slice(0, 5);
  if (!suggestions.length) throw new Error('The model returned no suggestions');
  return suggestions;
}

// ---------------------------------------------------------------- P4: [model assign]
// (r11 spec: artifact record) + (r12 library: artifact visual)* -> (r13 fitLabels: label categorical)*
export async function assignFit({ spec, library }) {
  const allImages = [];
  const blocks = library.map((item, i) => {
    const { text, images } = svgForPrompt(item.svg, `L${i + 1}_`);
    allImages.push(...images.slice(0, 1));
    const short = text.length > 8000 ? text.slice(0, 8000) + '\n<!-- truncated -->' : text;
    return `### Image ${i + 1} (id ${item.id}, "${item.name}")\n${short}`;
  });
  const schema = {
    type: 'object',
    properties: {
      labels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            label: { type: 'string', enum: FIT_LABELS },
            reason: { type: 'string', maxLength: 160 },
          },
          required: ['id', 'label', 'reason'],
        },
      },
    },
    required: ['labels'],
  };
  const specText = Object.entries(spec).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('\n');
  const out = await callModel({
    system: `You match images against a design specification. For every image you assign exactly one label: ${FIT_LABELS.map(l => `"${l}"`).join(', ')}.`,
    prompt: `Design specification:\n${specText}\n\nImages:\n\n${blocks.join('\n\n')}\n\nLabel every image by id.`,
    schema, images: allImages.slice(0, 8),
  });
  const byId = new Map((out.labels || []).filter(l => FIT_LABELS.includes(l.label)).map(l => [l.id, l]));
  return library.map(item => {
    const l = byId.get(item.id);
    return { id: item.id, label: l ? l.label : null, reason: l ? String(l.reason).slice(0, 160) : 'Not labelled by the model', missing: !l };
  });
}
