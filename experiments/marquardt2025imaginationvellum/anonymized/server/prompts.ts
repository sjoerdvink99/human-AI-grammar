// One prompt per model operation. Each is built only from the request record it receives.
import type { GenerateRequest, ModifyRequest, Rect, Stroke } from '../src/types.ts';

export const SVG_SYSTEM = `You are an illustrator who draws only in SVG.
Reply with exactly one complete <svg> element and nothing else: no prose, no markdown fences.
Rules: use xmlns="http://www.w3.org/2000/svg"; use the viewBox you are given; no <script>, no <foreignObject>,
no external links or fonts, no raster <image>. Fill the whole viewBox (no transparent margins unless asked).
Prefer rich but compact drawings: gradients, layered shapes and paths, under 12 KB.`;

const r = (b: Rect) => `x=${Math.round(b.x)}, y=${Math.round(b.y)}, width=${Math.round(b.w)}, height=${Math.round(b.h)}`;

function strokesToText(strokes: Stroke[]): string {
  return strokes
    .slice(0, 30)
    .map((s, i) => {
      const step = Math.max(1, Math.floor(s.length / 24));
      const pts = s.filter((_, j) => j % step === 0 || j === s.length - 1).map((p) => `${Math.round(p.x)},${Math.round(p.y)}`);
      return `stroke ${i + 1}: ${pts.join(' ')}`;
    })
    .join('\n');
}

/** model_1 generate (processes 2, 3, 7). */
export function generatePrompt(req: GenerateRequest): string {
  const lines = [
    `Draw a new image as SVG with viewBox="0 0 ${req.width} ${req.height}".`,
    `Subject: ${req.prompt}`,
  ];
  if (req.kind) lines.push(`Kind of element: ${req.kind}. ${KIND_HINT[req.kind]}`);
  if (req.context?.length) lines.push(`It will be placed on a design board that also contains: ${req.context.join('; ')}. Make it fit.`);
  if (req.sketch?.strokes.length) {
    lines.push('Follow the composition of this rough sketch drawn by the user (polyline points in viewBox coordinates). Turn it into a finished image: keep the positions and outlines of the sketched shapes.');
    lines.push(strokesToText(req.sketch.strokes));
  }
  return lines.join('\n');
}

const KIND_HINT: Record<NonNullable<GenerateRequest['kind']>, string> = {
  illustration: 'A self-contained illustration with a clear focal subject.',
  icon: 'A simple, bold, flat icon with few colours; it may have a transparent background.',
  background: 'A full-bleed background texture or scene with no strong focal subject, so text can sit on top.',
  pattern: 'A seamless repeating decorative pattern.',
  'photo-like scene': 'A detailed, realistic-looking scene with lighting, depth and gradients.',
};

/** model_1 modify (processes 4, 5, 6, 8, 9, 10). */
export function modifyPrompt(req: ModifyRequest): string {
  const head = `Here is an SVG image with viewBox="0 0 ${req.width} ${req.height}":\n${req.svg}\n\n`;
  const prompts = [
    req.contentPrompts?.length ? `Content prompts: ${req.contentPrompts.join('; ')}.` : '',
    req.stylePrompts?.length ? `Style prompts: ${req.stylePrompts.join('; ')}.` : '',
  ].filter(Boolean).join('\n');
  const tail = `\nReturn the complete edited SVG with the same viewBox.`;
  switch (req.operation) {
    case 'sketch-edit':
      return head + `Edit only the area ${r(req.region!)}. Inside it the user sketched new content (polylines in viewBox coordinates):\n${strokesToText(req.strokes ?? [])}\nAdd or redraw content inside that area so it follows the sketch, guided by the prompts below; keep everything outside the area unchanged.\n${prompts}` + tail;
    case 'move':
      return head + `Move the object located in ${r(req.region!)} so that it occupies ${r(req.target!)}. Fill the area it leaves with plausible background. Keep everything else unchanged.` + tail;
    case 'resize':
      return head + `Resize the object located in ${r(req.region!)} so that it occupies ${r(req.target!)} (scale it, keep it recognisable and in proportion where possible). Repair the surroundings. Keep everything else unchanged.` + tail;
    case 'restyle':
      return head + `This SVG is a region cut from a design board, containing several separate elements. Redraw it as ONE coherent, harmonised image: keep the layout, subjects and any text, but unify colours, lighting and rendering style.\n${prompts}` + tail;
    case 'blend':
      return head + `This SVG is a rough collage of cut-outs taken from different images, arranged by the user. Blend it into a single seamless image: keep each cut-out's subject and position, remove hard seams, and unify lighting, colour and style.` + tail;
    case 'refine': {
      const notes = (req.notes ?? []).map((n) => `note at ${Math.round(n.at.x)},${Math.round(n.at.y)}: "${n.text}"`).join('\n');
      return head + `The user annotated this image to request changes. Red pen marks (polylines in viewBox coordinates) show where and what to change; circled or crossed areas should be fixed or removed, drawn shapes should be added as real content.\n${strokesToText(req.strokes ?? [])}\n${notes}\nApply the requested changes and remove all annotation marks.` + tail;
    }
  }
}

/** model_2 expand (process 13). */
export const EXPAND_SYSTEM = 'You write prompts for an image generator. Reply with the prompt only, one paragraph, no preamble.';
export function expandPrompt(contentPrompts: string[], stylePrompts: string[]): string {
  return `Merge and expand the following into one detailed image prompt (60-120 words) that covers every content item and applies every style item.\nContent prompts:\n${contentPrompts.map((p) => `- ${p}`).join('\n') || '- (none)'}\nStyle prompts:\n${stylePrompts.map((p) => `- ${p}`).join('\n') || '- (none)'}`;
}

/** model_3 extract (process 14). */
export const CAPTION_SYSTEM = 'You describe images. Reply with the description only.';
export function captionPrompt(svg: string): string {
  return `Here is the SVG source of an image. Describe what the rendered image shows in one or two sentences (subjects, composition, colours, style). Do not mention SVG or code.\n\n${svg}`;
}
