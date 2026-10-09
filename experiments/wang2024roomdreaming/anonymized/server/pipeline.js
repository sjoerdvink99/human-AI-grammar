// Transformations of the design, one function per step.
import { callModel, callModelJson } from './provider.js';
import {
  validateLayout, validateRegions, makeValidateExpansions, sanitizeSvg, validateKeywords,
} from './schemas.js';

const fmt = (v) => JSON.stringify(v);

// ---------------------------------------------------------------- process 1

/** [model_1 extract]: r1 (reference image) -> r2 (object layout boxes) */
export async function extractLayout(referenceImage) {
  return callModelJson(
    {
      role: 'model_1',
      system:
        'You are an object-layout detector. You look at an image and return the bounding boxes of its salient objects. ' +
        'Answer with JSON only.',
      files: [referenceImage.path],
      prompt:
        `The image is ${referenceImage.width}x${referenceImage.height} pixels.\n` +
        'List the 3-15 most salient distinct objects or elements. For each give a short label and a bounding box in ' +
        'coordinates normalised to 0..1 relative to the image (x,y = top-left corner, w,h = width,height).\n' +
        'Return exactly: {"objects":[{"label":"...","x":0.0,"y":0.0,"w":0.0,"h":0.0}]}',
    },
    validateLayout,
  );
}

/** [model_2 extract]: r1 + r2 -> r3 (coarse region polygons) */
export async function extractRegions(referenceImage, layout) {
  return callModelJson(
    {
      role: 'model_2',
      system:
        'You are a coarse scene segmenter. You divide an image into its large background/surface regions as polygons. ' +
        'Answer with JSON only.',
      files: [referenceImage.path],
      prompt:
        `The image is ${referenceImage.width}x${referenceImage.height} pixels. Objects already detected: ${fmt(layout.map((o) => o.label))}.\n` +
        'Segment the image into 3-10 large regions that together cover the whole frame (e.g. sky, wall, floor, ground, water, ' +
        'background, foreground surface). Each region is a polygon of 3-12 points with coordinates normalised to 0..1 ' +
        '([x,y], origin top-left).\n' +
        'Return exactly: {"regions":[{"label":"...","points":[[0,0],[1,0],[1,0.5]]}]}',
    },
    validateRegions,
  );
}

// ---------------------------------------------------------------- process 2

/** [model_3 expand]~: r1 + r2 + r3 + r4 + r5 + r6* -> r7* (one expanded description per variation) */
export async function expandBrief({ referenceImage, layout, regions, brief, settings, keywords }) {
  const n = settings.variations;
  return callModelJson(
    {
      role: 'model_3',
      system:
        'You are a creative prompt writer for structure-preserving image generation. You expand a short design brief into ' +
        'distinct, concrete visual descriptions that keep the reference image\'s composition. Answer with JSON only.',
      files: referenceImage ? [referenceImage.path] : [],
      prompt:
        `Reference image (attached) structure:\n- objects (normalised boxes): ${fmt(layout)}\n- regions: ${fmt(regions.map((r) => r.label))}\n\n` +
        `Design brief: ${brief}\nSettings: ${fmt(settings)}\nKeywords to honour: ${keywords.length ? keywords.join(', ') : '(none)'}\n\n` +
        `Write ${n} clearly different interpretations of the brief. Each is ONE line of 8-16 short comma-separated descriptive ` +
        'phrases (materials, colours, lighting, textures, per-object treatments), referring to the objects and regions by label. ' +
        'Do not repeat the brief verbatim.\n' +
        `Return exactly: {"expansions":["phrase, phrase, ...", ...]} with ${n} items.`,
    },
    makeValidateExpansions(n),
  );
}

/** [tool compose]: r7* + r4 + r5 + r6* -> r8* (final prompts, deterministic template) */
export function composePrompts({ expansions, brief, settings, keywords }) {
  return expansions.map((exp) => {
    const parts = [
      exp.replace(/[.\s]+$/, ''),
      `brief: ${brief}`,
      settings.style && `style: ${settings.style}`,
      settings.palette && `palette: ${settings.palette}`,
      settings.mood && `mood: ${settings.mood}`,
      keywords.length && `keywords: ${keywords.join(', ')}`,
      `structure adherence: ${settings.structureStrength}`,
    ].filter(Boolean);
    return parts.join(' | ');
  });
}

const STRENGTH_TEXT = {
  strict: 'Place every object exactly inside its box and follow the region polygons exactly.',
  balanced: 'Keep every object roughly in its box and keep the region arrangement; small deviations are fine.',
  loose: 'Use the boxes and regions as a loose compositional guide; you may reinterpret shapes freely.',
};

/** [model_4 generate]~: r2 + r3 + one r8 prompt -> one r9 image (SVG). */
export async function generateImage({ layout, regions, prompt, settings, aspect }) {
  const W = 768;
  const H = Math.round(W / (aspect || 1));
  const text = await callModel({
    role: 'model_4',
    system:
      'You are an image generator that renders images as a single self-contained SVG document. You draw rich, detailed, ' +
      'painterly illustrations with gradients, layered shapes and texture patterns. You never include scripts, external ' +
      'images, fonts or text labels. Output only the SVG.',
    prompt:
      `Canvas: viewBox="0 0 ${W} ${H}" width="${W}" height="${H}".\n` +
      `Spatial conditioning (normalised 0..1, multiply by canvas size):\n- object boxes: ${fmt(layout)}\n- region polygons: ${fmt(regions)}\n` +
      `${STRENGTH_TEXT[settings.structureStrength]}\n\nPrompt: ${prompt}\n\n` +
      'Return only the <svg>...</svg> document (under 60 KB).',
  });
  return sanitizeSvg(text);
}

/** Runs model_4 once per composed prompt, reporting each image as it completes. */
export async function generateImages({ layout, regions, prompts, settings, aspect }, onImage) {
  await Promise.all(
    prompts.map(async (prompt, i) => {
      try {
        const svg = await generateImage({ layout, regions, prompt, settings, aspect });
        onImage(i, { svg });
      } catch (e) {
        onImage(i, { error: e.message });
      }
    }),
  );
}

// ---------------------------------------------------------------- process 3

/** Candidate keywords a human can tick on a selected image: the phrases of its expansion (r7). */
export function candidateKeywords(expansion) {
  return validateKeywords(
    String(expansion)
      .split(/[,;]|\s\|\s/)
      .map((s) => s.trim().replace(/\.$/, ''))
      .filter((s) => s && s.split(/\s+/).length <= 10),
  );
}

/** [tool expand]: r10 (selection) + r6* -> r6_2* (keyword list extended with the selected keywords) */
export function mergeSelection(keywords, selection) {
  return validateKeywords([...keywords, ...selection.keywords]);
}
