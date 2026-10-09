// [model compose]~ : (room_1 + images_1*) -> (room_1 + composite_image_1)
// The design calls for an image-to-image generative model. The only model available
// is the Claude Code CLI, which reads images but cannot emit pixels, so the composite is
// an SVG scene that embeds the members' own photographs (referenced as img:N) and adds
// model-drawn artwork around and between them. Swap `composeImages` for a real
// image-to-image provider without touching the rest of the app.
import fs from 'node:fs';
import path from 'node:path';
import { callModel, extractJson } from './model.js';

export const CANVAS = { width: 1200, height: 900 };

export function buildComposePrompt(room, images, attempt = null) {
  const list = images
    .map((img, i) => `- img:${i} -> file ./${img.file} — contributed by ${img.memberName}${img.caption ? `, who says: "${img.caption}"` : ''}`)
    .join('\n');
  return `You are the image-composition model in a family storytelling app. Family "${room.name}" has each contributed one personally meaningful image. Combine ALL of them into ONE composite image that the family will look at together to tell stories about memories, culture and belonging.

First use the Read tool to look at every image file listed below (they are in the current directory):
${list}

Then design the composite as an SVG scene:
- Root element: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" width="${CANVAS.width}" height="${CANVAS.height}">.
- Embed each photograph with <image href="img:N" .../> using exactly those placeholder hrefs (the server swaps in the real pixels). EVERY image img:0..img:${images.length - 1} must appear at least once. Use preserveAspectRatio="xMidYMid slice" where you crop.
- Blend them into one coherent picture, not a grid: overlapping shapes, clipPath/mask with soft gradient edges, opacity, a shared background and colour palette drawn from the photos, and drawn connecting motifs (paths, threads, landscapes, patterns, symbols) that echo what you saw in the images and the captions.
- Allowed: shapes, paths, gradients, patterns, filters, clipPath, mask, text (sparingly). Forbidden: <script>, <foreignObject>, event handlers, external URLs, CSS @import.
- Keep the SVG under 40 KB.

Respond with ONLY a JSON object, no prose:
{"title": "short evocative title", "description": "2-3 sentences describing what the composite shows and how the contributions are woven together", "story_prompts": ["3 short open questions that invite family members to share memories about the composite"], "svg": "<svg ...>...</svg>"}${attempt ? `\n\nYour previous answer was rejected: ${attempt}. Fix that and answer again.` : ''}`;
}

/** Validate and sanitise the model's SVG; enforce that every contribution is combined. */
export function validateComposite(out, imageCount) {
  if (!out || typeof out !== 'object') throw new Error('output is not an object');
  let svg = String(out.svg || '').trim();
  if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>\s*$/i.test(svg)) throw new Error('svg must be a single <svg>…</svg> element');
  if (svg.length > 200_000) throw new Error('svg is too large');
  svg = sanitizeSvg(svg);
  for (let i = 0; i < imageCount; i++) {
    if (!new RegExp(`href\\s*=\\s*["']img:${i}["']`).test(svg)) throw new Error(`image img:${i} is missing from the composite`);
  }
  if (!/xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(svg)) {
    svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const prompts = Array.isArray(out.story_prompts) ? out.story_prompts.map(String).filter(Boolean).slice(0, 5) : [];
  return {
    title: String(out.title || 'Our composite').slice(0, 120),
    description: String(out.description || '').slice(0, 1000),
    storyPrompts: prompts,
    svg,
  };
}

export function sanitizeSvg(svg) {
  return svg
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    // only internal (#id) and img:N references are allowed
    .replace(/((?:xlink:)?href)\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, attr, _q, a, b) => {
      const v = (a ?? b ?? '').trim();
      return /^(#[\w-]+|img:\d+)$/.test(v) ? `href="${v}"` : '';
    })
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
}

/** Replace img:N placeholders with data URIs so the SVG is self-contained (and renders inside <img>). */
export function inlineImages(svg, images, dir) {
  return svg.replace(/href="img:(\d+)"/g, (m, n) => {
    const img = images[Number(n)];
    if (!img) return '';
    const b64 = fs.readFileSync(path.join(dir, img.file)).toString('base64');
    return `href="data:${img.mime};base64,${b64}"`;
  });
}

/** Run the model step with one validated retry. Returns the composite fields plus the self-contained SVG. */
export async function composeImages(room, images, dir) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = buildComposePrompt(room, images, lastError);
    const text = await callModel({ prompt, cwd: dir, readFiles: true });
    try {
      const result = validateComposite(extractJson(text), images.length);
      return { ...result, svg: inlineImages(result.svg, images, dir) };
    } catch (e) {
      lastError = e.message;
    }
  }
  throw new Error(`the model did not produce a valid composite: ${lastError}`);
}
