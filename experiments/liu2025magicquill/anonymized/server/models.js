// The three model roles of the design. One prompt per operation, built only from the
// representations present in the state that precedes the step.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { callModel } from './llm.js';
import { sanitizeSvg } from './schemas.js';

async function withImages(images, fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    const paths = {};
    for (const [name, dataUrl] of Object.entries(images)) {
      const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
      if (!m) throw new Error(`image ${name} must be a PNG data URL`);
      const p = path.join(dir, `${name}.png`);
      await writeFile(p, Buffer.from(m[1], 'base64'));
      paths[name] = p;
    }
    return await fn(paths, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function pointList(points) {
  return points
    .map((p, i) => `#${i + 1} (${p.x}, ${p.y}) ${p.positive ? 'ON the object (include)' : 'NOT on the object (exclude)'}`)
    .join('\n');
}

// ---------------------------------------------------------------- model_1 generate~
// (r1 + r2* + r3) -> r4: the edit prompt.
export async function model1Generate({ image, annotated, points, request, width, height }) {
  return withImages({ image, annotated }, async (p, cwd) => {
    const out = await callModel({
      cwd,
      system:
        'You are the prompt writer of an image editor. A user clicked on an object in a photo and filled a short edit request. ' +
        'Write one precise inpainting prompt that describes what the marked region must look like after the edit: ' +
        'name the object, its new appearance, material, colour, lighting and perspective consistent with the rest of the image. ' +
        'Describe only the content of the edited region, in at most 80 words.',
      prompt:
        `Image size: ${width}x${height} pixels. ${p.image} is the image; ${p.annotated} shows the same image with the clicked points drawn as numbered green (include) and red (exclude) dots.\n` +
        `Clicked points:\n${pointList(points)}\n\n` +
        `Edit request: action = ${request.action}; change = "${request.change}".`,
      images: [p.image, p.annotated],
      schema: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'short name of the object that was clicked' },
          prompt: { type: 'string', description: 'the inpainting prompt for the edited region' },
        },
        required: ['target', 'prompt'],
      },
    });
    const prompt = String(out.prompt || '').trim().slice(0, 800);
    if (!prompt) throw new Error('model_1 returned an empty prompt');
    return { target: String(out.target || '').slice(0, 80), prompt };
  });
}

// ---------------------------------------------------------------- model_2 extract
// (r1 + r2*) -> r5: segmentation of the clicked object as polygons (rasterised to a mask in the browser).
export async function model2Extract({ image, annotated, points, width, height }) {
  return withImages({ image, annotated }, async (p, cwd) => {
    const out = await callModel({
      cwd,
      system:
        'You are a segmentation model. Given an image and clicked points, outline the single object that the include-points lie on ' +
        'and that the exclude-points do not lie on. Return a tight polygon outline of the whole object in pixel coordinates ' +
        '(origin top-left, x to the right, y down). Use 12 to 60 vertices following the object boundary. ' +
        'If the object has separate parts, return several polygons.',
      prompt:
        `Image size: ${width}x${height} pixels. ${p.image} is the image; ${p.annotated} shows the clicked points as numbered dots ` +
        `(green = include, red = exclude).\nClicked points:\n${pointList(points)}`,
      images: [p.image, p.annotated],
      schema: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          polygons: {
            type: 'array',
            items: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
          },
        },
        required: ['label', 'polygons'],
      },
    });
    const polygons = (Array.isArray(out.polygons) ? out.polygons : [])
      .map((poly) =>
        (Array.isArray(poly) ? poly : [])
          .filter((pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
          .map(([x, y]) => [Math.min(width, Math.max(0, x)), Math.min(height, Math.max(0, y))]),
      )
      .filter((poly) => poly.length >= 3)
      .slice(0, 10);
    return { label: String(out.label || '').slice(0, 80), polygons };
  });
}

// ---------------------------------------------------------------- model_3 modify~
// (r1 + r3/r11 + r4? + r6 + r7 + r8) -> edited region, as a base-layer choice plus an SVG patch.
export async function model3Modify({ original, masked, mask, context, box, request, prompt }) {
  return withImages({ original, masked, mask, context }, async (p, cwd) => {
    const isRemoval = request.action === 'remove';
    const task = isRemoval
      ? `Remove the masked object and repaint the region as the background that would be behind it.` +
        (request.background_hint ? ` Background hint from the user: "${request.background_hint}".` : '')
      : `Edit request: action = ${request.action}; change = "${request.change}".\nInpainting prompt:\n${prompt}`;
    const out = await callModel({
      cwd,
      system:
        'You are an inpainting model that paints with SVG. You receive a crop of an image, the same crop with the region to repaint ' +
        'blanked out, a binary mask (white = repaint) and the whole masked image for context. You return:\n' +
        '- base: the layer under your SVG inside the mask: "original" keeps the old pixels (good for recolor/restyle with semi-transparent overlays), ' +
        '"surrounding" fills the hole by smoothly extending the surrounding pixels (good for removal and for replacing with a different object), ' +
        '"none" leaves it empty so your SVG must cover the whole mask.\n' +
        'For removal, almost always choose "surrounding" and keep the SVG subtle (semi-transparent texture or shading only), ' +
        'because flat opaque colours that differ slightly from the surroundings leave a visible ghost of the removed object.\n' +
        `- svg: a complete <svg> document with viewBox "0 0 ${box.w} ${box.h}" (crop pixel coordinates). Paint what the masked region should contain, ` +
        'matching the colours, light direction, shading and texture of the surroundings. Use gradients, filters (feGaussianBlur, feTurbulence) and ' +
        'opacity for a natural look. Only pixels inside the mask are used, so you may paint beyond its edge. No text, no scripts, no external images.',
      prompt:
        `Crop: x=${box.x}, y=${box.y}, ${box.w}x${box.h} pixels.\n` +
        `${p.original}: original crop. ${p.masked}: crop with the region blanked. ${p.mask}: mask crop. ${p.context}: whole masked image.\n\n${task}`,
      images: [p.original, p.masked, p.mask, p.context],
      schema: {
        type: 'object',
        properties: {
          base: { type: 'string', enum: ['original', 'surrounding', 'none'] },
          svg: { type: 'string' },
          note: { type: 'string', description: 'one sentence on what was painted' },
        },
        required: ['base', 'svg'],
      },
    });
    const base = ['original', 'surrounding', 'none'].includes(out.base) ? out.base : 'surrounding';
    return { base, svg: sanitizeSvg(out.svg, box.w, box.h), note: String(out.note || '').slice(0, 300) };
  });
}
