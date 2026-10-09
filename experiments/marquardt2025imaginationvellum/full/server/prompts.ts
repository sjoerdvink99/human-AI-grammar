// One prompt per model operation. Each is built only from the representations in the preceding state.
import type { GenRequest } from '../shared/types.ts';

// ---------------------------------------------------------------- model_1 (diffusion stand-in)

export const MODEL1_SYSTEM = `You are the image generator of a visual ideation canvas for designers. You stand in for a diffusion model with ControlNet: you receive a generation request and you render exactly one concept sketch as SVG.

Output rules:
- Output only one <svg> element with viewBox="0 0 512 512". No prose, no markdown fences.
- Do not use <script>, <foreignObject>, <image>, external references or CSS @import.
- Draw a real design sketch (an object, product, character, scene or layout) with expressive strokes, not an abstract icon. Use 20-200 elements.
- Use a white or transparent background unless the requested style needs one.
- Never add text captions describing the request; only draw.`;

const CONTROL_TEXT: Record<string, string> = {
  lineart: 'Structure guidance LINEART: keep the outlines, silhouette and composition of the source nearly exactly.',
  scribble: 'Structure guidance SCRIBBLE: keep the rough layout and main masses of the source, details may change.',
  none: 'No structure guidance: the source only inspires the result, its layout may change freely.',
};

const FIDELITY_TEXT: Record<string, string> = {
  high: 'Style fidelity HIGH: copy the style reference closely (line quality, palette, shading, texture, rendering technique).',
  medium: 'Style fidelity MEDIUM: clearly borrow the style reference\'s palette and rendering technique, adapted to the content.',
  low: 'Style fidelity LOW: only hint at the style reference (e.g. palette or line weight); keep the content\'s own look.',
};

const KIND_TEXT: Record<GenRequest['kind'], string> = {
  'select-generate':
    'Generate a NEW sketch that uses the source image (the user\'s selected canvas content) as visual guidance: follow its subject and composition, render it in the requested style.',
  semantic:
    'Generate a sketch for one position along a semantic path. The prompt weights blend the concepts nearby on the canvas; give strongly weighted concepts more visual presence and blend weaker ones in.',
  transform:
    'Transform the source image into a new sketch guided by the weighted prompt, while preserving the source\'s details as directed by the structure guidance.',
  variation:
    'Create a design variation of the source image. Divergence and structure guidance say how far the variation may drift from the source.',
  style:
    'Render the content in the style of the style reference at the requested fidelity.',
  stamp: 'Generate one image from the prompt.',
  lens:
    'Remix the canvas content seen through a lens (the source image) in place: keep its spatial layout so the result still fits the surrounding canvas, but reinterpret it according to the nearby intent tags in the prompt.',
  remix:
    'The source image is a collage the user made from cropped parts of earlier sketches plus hand-drawn details. Generate one coherent new design sketch that unifies those parts.',
  redraw:
    'The source image is a generated sketch the user has drawn changes over (the darker / coloured overlay strokes). Produce a revised clean sketch that incorporates the drawn changes and keeps everything else.',
};

export function model1Prompt(req: GenRequest): string {
  const parts: string[] = [`Operation: ${req.op}.`, KIND_TEXT[req.kind]];
  if (req.prompt.trim()) parts.push(`Prompt (weights in parentheses, higher = stronger): ${req.prompt}`);
  if (req.augmentedIntent?.trim()) parts.push(`Elaborated intent from the designer's tags: ${req.augmentedIntent}`);
  if (req.style) parts.push(`Visual style: ${req.style}.`);
  if (req.control) parts.push(`${CONTROL_TEXT[req.control.type]} Guidance weight ${req.control.weight.toFixed(2)} (0 = ignore source structure, 1 = follow exactly).`);
  if (req.guidanceScale !== undefined)
    parts.push(`Guidance scale ${req.guidanceScale.toFixed(1)} on a 1-15 scale: low = free, surprising, divergent; high = conservative, literal.`);
  if (req.fidelity) parts.push(FIDELITY_TEXT[req.fidelity]);
  if (req.sourceImage) parts.push('The image "source" is the source content.');
  if (req.styleImage) parts.push('The image "style_reference" is the style reference.');
  if (req.sourceSvg) parts.push(`The source is itself an SVG sketch; its markup is:\n${req.sourceSvg.slice(0, 30_000)}`);
  parts.push('Return only the SVG.');
  return parts.join('\n\n');
}

// ---------------------------------------------------------------- model_2 (LLM, process 13)

export const MODEL2_SYSTEM = `You help designers on a visual ideation canvas. You elaborate short intent tags into one rich, concrete image prompt. Answer with the prompt text only: one paragraph, at most 80 words, no lists, no preamble.`;

export function model2ExpandPrompt(globalTags: string[], localTags: string[]): string {
  return `Global tags (apply to the whole canvas): ${globalTags.join('; ') || '(none)'}
Local tags (placed on the canvas): ${localTags.join('; ') || '(none)'}

Elaborate this textual intent into an augmented prompt that describes subject, form, materials, mood and visual style.`;
}

// ---------------------------------------------------------------- model_3 (VLM, process 14)

export const MODEL3_SYSTEM = `You are a vision-language model that analyses sketches and images on a design canvas. Be concrete and brief.`;

export const MODEL3_EXTRACT_PROMPT = `Analyse the image "sketch". Reply in at most 70 words, in two parts:
Content: what is depicted (subject, form, notable features, style).
Handwriting: transcribe any handwritten or written text, or write "none".`;
