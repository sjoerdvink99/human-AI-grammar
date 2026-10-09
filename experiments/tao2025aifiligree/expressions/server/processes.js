// Model steps of the design. One prompt per model operation, built only from the
// representations in the preceding state.
import { callModel } from './model.js';
import { ASPECTS, ValidationError, sanitizeSvg, getViewBox } from './validate.js';

const SVG_SYSTEM = `You are an image generator whose output medium is SVG.
You never ask questions and never explain. You answer in exactly this format:
CAPTION: <one short sentence describing the image>
<svg ...>...</svg>
The SVG must be self-contained: no <script>, no <foreignObject>, no external links, fonts or images.
Use shapes, paths, gradients and filters to make a rich, finished-looking picture.`;

/** Parse "CAPTION: ..." + <svg> answer; validate the SVG. */
function parseSvgAnswer(text, fallbackViewBox) {
  const cap = /CAPTION:\s*(.+)/i.exec(text);
  const svg = sanitizeSvg(text, fallbackViewBox);
  return { caption: cap ? cap[1].trim().slice(0, 300) : '', svg };
}

/** Run a model call that must yield an SVG; retry once when validation fails. */
async function generateSvg(call, fallbackViewBox) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await call(attempt);
    try {
      return parseSvgAnswer(text, fallbackViewBox);
    } catch (e) {
      lastErr = e;
    }
  }
  throw new ValidationError(`Model output failed validation: ${lastErr.message}`);
}

const DETAIL_HINT = {
  low: 'Keep it minimal: few large shapes.',
  medium: 'Use a moderate amount of detail.',
  high: 'Use rich detail: many layered shapes, textures and lighting.',
};

const VARIATION_DIRECTIONS = [
  'a straightforward, canonical interpretation',
  'an unexpected, bold interpretation',
  'a calm, restrained interpretation',
  'a playful interpretation with strong contrast',
  'an interpretation focused on composition and negative space',
  'an interpretation focused on texture and material',
];

/**
 * Process 1 — [model generate]~
 * (keywords_1 + generation_settings_1) -> (design_images_1)*
 */
export async function generateDesignImages({ keywords, generationSettings }) {
  const [w, h] = ASPECTS[generationSettings.aspectRatio];
  const viewBox = [0, 0, w, h];
  const jobs = Array.from({ length: generationSettings.count }, (_, i) => {
    const direction = VARIATION_DIRECTIONS[i % VARIATION_DIRECTIONS.length];
    return generateSvg(
      (attempt) =>
        callModel({
          system: SVG_SYSTEM,
          prompt: `Create design image #${i + 1} for these keywords: "${keywords}".
Style: ${generationSettings.style}.
${generationSettings.palette ? `Colour palette: ${generationSettings.palette}.` : 'Choose a fitting colour palette.'}
${DETAIL_HINT[generationSettings.detail]}
This variant should be ${direction}, distinct from other variants.
Use viewBox="0 0 ${w} ${h}".${attempt ? '\nYour previous answer was not a valid SVG; answer strictly in the required format.' : ''}`,
        }),
      viewBox,
    ).then((r) => ({ id: `design_${i + 1}`, ...r }), (e) => ({ id: `design_${i + 1}`, error: e.message }));
  });
  const results = await Promise.all(jobs);
  const ok = results.filter((r) => !r.error);
  if (!ok.length) throw new Error(`All generations failed: ${results[0].error}`);
  return results;
}

/**
 * Process 2 — [model generate]~
 * (reference_image_1 + image_prompt_1 + image_weight_1) -> (render_1)
 */
export async function generateRender({ referenceImage, imagePrompt, imageWeight }) {
  const pct = Math.round(imageWeight * 100);
  const weightHint =
    imageWeight >= 0.75
      ? 'Follow the reference image closely: keep its composition, layout, proportions and colours; apply the prompt only as a refinement.'
      : imageWeight >= 0.4
        ? 'Balance the reference image and the prompt: keep the main composition of the reference but let the prompt change content and style.'
        : 'Use the reference image only as loose inspiration (mood, colours); the prompt dominates.';
  let viewBox = [0, 0, 800, 600];
  if (referenceImage.ext === 'svg') viewBox = getViewBox(referenceImage.data.toString('utf8')) || viewBox;
  return generateSvg(
    (attempt) =>
      callModel({
        system: SVG_SYSTEM,
        files: [{ name: `reference.${referenceImage.ext}`, data: referenceImage.data }],
        prompt: `Look at the attached reference image, then create a render as an SVG.
Image prompt: "${imagePrompt}"
Image weight: ${pct}% (0% = ignore the reference, 100% = reproduce the reference). ${weightHint}
Match the aspect ratio of the reference image; use a viewBox about 800 units wide (use "0 0 800 600" if unsure).${
          attempt ? '\nYour previous answer was not a valid SVG; answer strictly in the required format.' : ''
        }`,
      }),
    viewBox,
  );
}

/**
 * Process 3 — [model modify]~
 * (render_1 + region_1 + edit_prompt_1) -> (render_1) [new version]
 */
export async function modifyRender({ render, region, editPrompt }) {
  const viewBox = getViewBox(render);
  return generateSvg(
    (attempt) =>
      callModel({
        system: SVG_SYSTEM,
        prompt: `Here is an SVG image:
${render}

Edit it inside this rectangular region only (in viewBox units): x=${region.x}, y=${region.y}, width=${region.width}, height=${region.height}.
Edit instruction: "${editPrompt}"
Rules: keep the same viewBox (${viewBox ? viewBox.join(' ') : 'as given'}); keep everything outside the region visually unchanged; changes must stay inside the region (use a clipPath on the region if needed). Return the complete edited SVG.${
          attempt ? '\nYour previous answer was not a valid SVG; answer strictly in the required format.' : ''
        }`,
      }),
    viewBox,
  );
}
