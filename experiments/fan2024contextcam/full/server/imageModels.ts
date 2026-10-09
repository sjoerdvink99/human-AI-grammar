// Image models: model_6 (diffusion generate) and model_7 (conditional image editing).
// No diffusion API is available in this environment, so the provider below asks the language model
// (through the single callModel() boundary) to paint SVG. Replace generateImage()/editImage() bodies to
// plug in a real diffusion backend; their signatures carry exactly the design's representations.
import { callModel } from './llm.ts';
import { EDITING_METHOD_LABELS, type EditingMethod, type ImageArtifact } from '../shared/types.ts';

const PAINTER_SYS =
  'You are an image generation model that outputs a single self-contained SVG illustration. Paint rich, finished artwork: layered shapes, gradients, texture via patterns/filters, considered lighting and composition. No text in the image unless asked. Never use <script>, <foreignObject>, event handlers or external URLs.';

const EDITOR_SYS =
  'You are a conditional image editing model operating on SVG. You apply exactly the requested edit with the requested method and preserve everything else. Never use <script>, <foreignObject>, event handlers or external URLs.';

/** model_6 generate: positive_prompt + negative_prompt → image */
export async function generateImage(input: { positive_prompt: string; negative_prompt: string }): Promise<ImageArtifact> {
  const text = await callModel({
    actor: 'model_6 generate (SVG painter)',
    system: PAINTER_SYS,
    prompt: `Positive prompt: ${input.positive_prompt}\nNegative prompt (must NOT appear): ${input.negative_prompt}\n\nOutput one SVG with viewBox="0 0 768 768" width="768" height="768". Output only the SVG markup, starting with <svg and ending with </svg>.`,
    timeoutMs: 300_000,
  });
  return { mime: 'image/svg+xml', data: sanitizeSvg(extractSvg(text)) };
}

/** model_7 modify on a generated SVG image: image + editing_model + edit_prompt → image (new version) */
export async function editImage(input: { image: ImageArtifact; editing_model: EditingMethod; edit_prompt: string }): Promise<ImageArtifact> {
  const text = await callModel({
    actor: `model_7 modify (${input.editing_model})`,
    system: EDITOR_SYS,
    prompt: `Editing method: ${input.editing_model} — ${EDITING_METHOD_LABELS[input.editing_model]}\n${methodGuidance(input.editing_model)}\nEdit prompt: ${input.edit_prompt}\n\nSource image (SVG):\n${input.image.data}\n\nOutput the complete edited SVG (same viewBox and size). Output only the SVG markup.`,
    timeoutMs: 300_000,
  });
  return { mime: 'image/svg+xml', data: sanitizeSvg(extractSvg(text)) };
}

/** model_7 modify on an uploaded photo: photo + photo_editing_model + photo_edit_prompt → photo_edit.
 * The edit is rendered as SVG layers (filters + overlay) composited over the original photo. */
export async function editPhoto(input: {
  photo_data_url: string;
  width: number;
  height: number;
  photo_description: string;
  editing_model: EditingMethod;
  edit_prompt: string;
}): Promise<ImageArtifact> {
  const { width: W, height: H } = input;
  const text = await callModel({
    actor: `model_7 modify photo (${input.editing_model})`,
    system: EDITOR_SYS,
    prompt: `You edit a ${W}x${H} photograph. You cannot change its pixels directly; you produce SVG that is composited over it.
Photo content: ${input.photo_description}
Editing method: ${input.editing_model} — ${EDITING_METHOD_LABELS[input.editing_model]}
${methodGuidance(input.editing_model)}
Edit prompt: ${input.edit_prompt}

Return exactly two blocks:
<defs>…filters/gradients/patterns you need…</defs>
<layers>…SVG elements drawn on top of the photo, in the coordinate system 0..${W} x 0..${H}…</layers>
Optionally, inside <defs>, define a filter with id="photo-filter" to be applied to the photo itself (for style transfer or colour/light changes). Paint added objects with care so they sit convincingly in the scene (shading, shadows).`,
    timeoutMs: 300_000,
  });
  const defs = (text.match(/<defs>([\s\S]*?)<\/defs>/) ?? [])[1] ?? '';
  const layers = (text.match(/<layers>([\s\S]*?)<\/layers>/) ?? [])[1] ?? '';
  if (!defs && !layers) throw new Error('model_7: no edit layers returned');
  const hasFilter = /id=["']photo-filter["']/.test(defs);
  const safeDataUrl = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.photo_data_url) ? input.photo_data_url : '';
  if (!safeDataUrl) throw new Error('invalid photo data');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${sanitizeFragment(defs)}</defs><image href="${safeDataUrl}" x="0" y="0" width="${W}" height="${H}"${hasFilter ? ' filter="url(#photo-filter)"' : ''}/>${sanitizeFragment(layers)}</svg>`;
  return { mime: 'image/svg+xml', data: svg };
}

function methodGuidance(m: EditingMethod): string {
  switch (m) {
    case 'instruct_edit':
      return 'Apply the instruction globally while keeping the composition recognisable.';
    case 'inpaint_add':
      return 'Add new elements only in the named region; leave all other elements untouched.';
    case 'remove_replace':
      return 'Remove or replace only the named object; fill the area plausibly; leave the rest untouched.';
    case 'style_transfer':
      return 'Keep the content and layout but restyle colours, strokes and texture to the target style.';
    case 'background_replace':
      return 'Replace the background only; keep foreground subjects as they are.';
    case 'color_light':
      return 'Change only colours, lighting, time of day or atmosphere.';
  }
}

export function extractSvg(text: string): string {
  const start = text.indexOf('<svg');
  const end = text.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('image model returned no SVG');
  return text.slice(start, end + 6);
}

/** Remove active content and external references from model-produced SVG. */
export function sanitizeFragment(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, '')
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
}

export function sanitizeSvg(svg: string): string {
  let s = sanitizeFragment(svg);
  if (!/xmlns=/.test(s.slice(0, 300))) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}
