// The three model roles of the design.
//   model_1 = multimodal language model    -> predictPrompt()   [model_1 generate]~
//   model_2 = CNN edge detection model     -> extractEdges()    [model_2 extract]
//   model_3 = latent diffusion image editor -> editImage()      [model_3 modify]~
import sharp from 'sharp';
import { callModel } from './llm.js';
import { boxBlur, encodePng, maskBBox } from './raster.js';

// ---------------------------------------------------------------- model_1

const PROMPT_SYSTEM = `You are the prompt-prediction component of a stroke-based image editor.
Users draw strokes on an image instead of typing. You infer the edit they intend and write it as a short
editing prompt for an image-editing diffusion model.
Stroke legend in the annotated image: GREEN lines = "add" strokes (sketch of new structure or object outline);
RED translucent areas = "subtract" strokes (content to remove); strokes in any OTHER colour = "color" strokes
(repaint that area in that colour).
Rules: describe the RESULT, not the strokes. Mention the object/material and colour when inferable.
Use the surrounding image context (scene, style, lighting) to choose a plausible object.
3 to 25 words. No quotes, no mention of strokes, masks, or lines.
Answer with JSON only: {"prompt": "..."}`;

export async function predictPrompt({ imagePng, width, height, strokes }) {
  const annotated = await annotateStrokes(imagePng, width, height, strokes);
  const summary = strokes.map((s, i) => {
    const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
    return `${i + 1}. ${s.type}${s.type === 'color' ? ` ${s.color}` : ''} stroke, width ${s.width}px, bbox [${box.join(', ')}]`;
  }).join('\n');
  const prompt = `Image size ${width}x${height}. "original.png" is the image; "annotated.png" shows the user's strokes on it.
Strokes:
${summary}

Predict the editing prompt. Respond with JSON only.`;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({
        role: 'model_1 generate', system: PROMPT_SYSTEM, prompt,
        images: [{ name: 'original.png', png: imagePng }, { name: 'annotated.png', png: annotated }],
      });
      return validatePrompt(extractJson(text).prompt);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

/** prompt: 3–200 chars of plain text. */
export function validatePrompt(p) {
  const s = String(p ?? '').replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '').trim();
  if (s.length < 3) throw new Error('model_1 returned an empty prompt');
  return s.slice(0, 200);
}

async function annotateStrokes(imagePng, width, height, strokes) {
  const paint = (s) => (s.type === 'add' ? '#00ff00' : s.type === 'subtract' ? '#ff0000' : s.color);
  const parts = strokes.map((s) => {
    const d = 'M' + s.points.map((p) => `${p[0]} ${p[1]}`).join(' L') + (s.points.length === 1 ? ' l0.01 0' : '');
    const w = s.type === 'add' ? Math.max(3, Math.min(s.width, 6)) : s.width;
    const op = s.type === 'subtract' ? 0.5 : 0.9;
    return `<path d="${d}" fill="none" stroke="${paint(s)}" stroke-opacity="${op}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join('')}</svg>`;
  return sharp(imagePng).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer();
}

// ---------------------------------------------------------------- model_2

/** Edge map: white edges on black, single channel. Provider: EDGE_PROVIDER=cnn (default) | claude. */
export async function extractEdges({ imagePng, width, height, threshold }) {
  if (process.env.EDGE_PROVIDER === 'claude') return extractEdgesWithModel({ imagePng, width, height });
  return convEdges({ imagePng, width, height, threshold });
}

/** Fixed-weight convolutional edge detector: Gaussian conv -> Sobel conv -> magnitude -> NMS -> threshold. */
export async function convEdges({ imagePng, width, height, threshold = 40 }) {
  const { data } = await sharp(imagePng).resize(width, height, { fit: 'fill' }).greyscale().blur(1.2).raw().toBuffer({ resolveWithObject: true });
  const ch = data.length / (width * height);
  const g = new Float32Array(width * height);
  for (let i = 0; i < g.length; i++) g[i] = data[i * ch];
  const mag = new Float32Array(g.length), dir = new Uint8Array(g.length);
  const at = (x, y) => g[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
      const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      const i = y * width + x;
      mag[i] = Math.hypot(gx, gy) / 4;
      const ang = ((Math.atan2(gy, gx) * 180) / Math.PI + 180) % 180;
      dir[i] = ang < 22.5 || ang >= 157.5 ? 0 : ang < 67.5 ? 1 : ang < 112.5 ? 2 : 3;
    }
  const out = new Uint8Array(g.length);
  const off = [[1, 0], [1, 1], [0, 1], [-1, 1]];
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x, m = mag[i];
      if (m < threshold) continue;
      const [dx, dy] = off[dir[i]];
      if (m >= mag[i + dy * width + dx] && m >= mag[i - dy * width - dx]) out[i] = 255;
    }
  return out;
}

async function extractEdgesWithModel({ imagePng, width, height }) {
  const text = await callModel({
    role: 'model_2 extract',
    system: 'You are an edge detector. You output SVG line drawings of the main contours of an image.',
    prompt: `Trace the important object contours and structural edges of image.png (${width}x${height}).
Output ONLY an SVG with width="${width}" height="${height}", a black background rect, and white polylines/paths (stroke-width 1.5, no fill).`,
    images: [{ name: 'image.png', png: imagePng }],
  });
  const png = await rasterizeSvg(sanitizeSvg(extractSvg(text)), width, height);
  const { data } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const ch = data.length / (width * height);
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = data[i * ch] > 100 ? 255 : 0;
  return out;
}

// ---------------------------------------------------------------- model_3

const EDIT_SYSTEM = `You are the image-editing renderer of an interactive editor, standing in for a latent diffusion
inpainting model. You receive crops of an image and of its control conditions and you paint a replacement patch
as SVG. The server rasterises your SVG and blends it into the image ONLY where the mask is white, with feathered
edges; everything outside the mask is discarded, so paint background continuing naturally all the way to the
patch borders.
Conditions:
- edge_condition: white lines are the structure the result must follow (object outlines, boundaries). Lines inside
  the mask are what the user wants drawn; regions without lines should be smooth/continuous.
- color_condition: the colour layout the result should have (strong colours = user colour strokes).
- mask: white = region to regenerate.
- context: the surrounding image with the regenerated region tinted magenta, for matching style, light and texture.
Painting guidance: match the image's style (photographic -> use gradients, soft shading, feGaussianBlur,
feTurbulence noise for texture; illustration -> cleaner shapes). Match the surrounding colours exactly at the
mask boundary. Never draw the magenta tint, the mask, or any text.
Output ONLY the SVG markup, nothing else. No <image>, <script>, <foreignObject>, or external references.`;

/** [model_3 modify]~ : returns { png, dataUrl-ready Buffer } of the full edited image. */
export async function editImage({ image, imagePng, cond, prompt, settings, mode }) {
  const { width, height } = image;
  const box = maskBBox(cond.raw.mask, width, height, Math.ceil(settings.feather) + 4);
  if (!box) throw new Error('nothing to edit: the mask is empty');
  const crop = (png) => sharp(png).extract(box).png().toBuffer();
  const context = await contextCrop(image, cond.raw.mask, box);

  const goal = mode === 'subtract'
    ? 'Remove the content inside the mask entirely and fill it with plausible background that continues the surroundings (inpainting). Do not add new objects.'
    : `Editing prompt: "${prompt}". Paint the result of this edit inside the mask. Adherence to the user's strokes (edge and colour conditions): ${Math.round(settings.strength * 100)}%.`;

  const text = `${goal}
The patch covers the bounding box x=${box.left}, y=${box.top}, w=${box.width}, h=${box.height} of a ${width}x${height} image.
The crops edge_condition.png, color_condition.png, mask.png are exactly that box; context.png shows the box with a margin around it (box drawn at offset x=${context.offX}, y=${context.offY}).
Respond with an SVG with width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}".`;

  const images = [
    { name: 'context.png', png: context.png },
    { name: 'edge_condition.png', png: await crop(cond.png.edgeCondition) },
    { name: 'color_condition.png', png: await crop(cond.png.colorCondition) },
    { name: 'mask.png', png: await crop(cond.png.mask) },
  ];

  let patch, lastErr;
  for (let attempt = 0; attempt < 2 && !patch; attempt++) {
    try {
      const out = await callModel({ role: `model_3 modify (${mode})`, system: EDIT_SYSTEM, prompt: text, images });
      patch = await rasterizeSvg(sanitizeSvg(extractSvg(out)), box.width, box.height);
    } catch (e) { lastErr = e; }
  }
  if (!patch) throw lastErr;
  return composite(image, cond.raw.mask, box, patch, settings.feather);
}

async function contextCrop(image, mask, box) {
  const { width, height, data } = image;
  const mx = Math.round(box.width * 0.5), my = Math.round(box.height * 0.5);
  const left = Math.max(0, box.left - mx), top = Math.max(0, box.top - my);
  const right = Math.min(width, box.left + box.width + mx), bottom = Math.min(height, box.top + box.height + my);
  const tinted = new Uint8Array(data);
  for (let i = 0; i < width * height; i++)
    if (mask[i] > 127) { tinted[i * 3] = (tinted[i * 3] + 255) >> 1; tinted[i * 3 + 1] >>= 1; tinted[i * 3 + 2] = (tinted[i * 3 + 2] + 255) >> 1; }
  const full = await encodePng(tinted, width, height, 3);
  const png = await sharp(full).extract({ left, top, width: right - left, height: bottom - top }).png().toBuffer();
  return { png, offX: box.left - left, offY: box.top - top };
}

/** Feathered blend of the patch into the image inside the mask. */
async function composite(image, mask, box, patchPng, feather) {
  const { width, height, data } = image;
  const { data: p } = await sharp(patchPng).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = feather >= 1 ? boxBlur(mask, width, height, 1, Math.max(1, feather / 2)) : Float32Array.from(mask);
  const out = new Uint8Array(data);
  for (let y = 0; y < box.height; y++)
    for (let x = 0; x < box.width; x++) {
      const gi = (box.top + y) * width + box.left + x;
      const a = Math.min(1, alpha[gi] / 255);
      if (a <= 0) continue;
      const pi = (y * box.width + x) * 3;
      for (let c = 0; c < 3; c++) out[gi * 3 + c] = Math.round(data[gi * 3 + c] * (1 - a) + p[pi + c] * a);
    }
  return encodePng(out, width, height, 3);
}

// ---------------------------------------------------------------- output validation

export function extractJson(text) {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) throw new Error('model returned no JSON');
  return JSON.parse(m[0]);
}

export function extractSvg(text) {
  const m = /<svg[\s\S]*<\/svg>/i.exec(text);
  if (!m) throw new Error('model returned no SVG');
  return m[0];
}

/** Strip anything that could execute or fetch. */
export function sanitizeSvg(svg) {
  return svg
    .replace(/<(script|foreignObject|image|use)\b[\s\S]*?(<\/\1>|\/>)/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
}

export async function rasterizeSvg(svg, width, height) {
  return sharp(Buffer.from(svg), { density: 72 }).resize(width, height, { fit: 'fill' }).flatten({ background: '#808080' }).png().toBuffer();
}
