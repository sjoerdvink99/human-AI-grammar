// Distinct model roles from the design, each with its own configuration.
export type ModelRole = 'model_1' | 'model_2' | 'model_3' | 'model_4' | 'model_5' | 'model_6';

export const ROLES: Record<ModelRole, { name: string; defaultModel: string; system: string }> = {
  model_1: {
    name: 'image captioning model',
    defaultModel: 'haiku',
    system:
      'You act as an image captioning model. You describe exactly what is visible in an image in one concise, literal sentence ' +
      '(subjects, materials, colors, style, mood). Do not speculate beyond what is visible.',
  },
  model_2: {
    name: 'large language model (keywords)',
    defaultModel: 'sonnet',
    system:
      'You assist graphic designers in ideation. You work with conceptual keywords: short noun phrases (1-3 words) naming ' +
      'subjects, motifs, styles, moods, materials, or concepts that can inspire a graphic design.',
  },
  model_3: {
    name: 'image segmentation model',
    defaultModel: 'sonnet',
    system:
      'You act as an image segmentation model. You locate the prominent, visually distinct objects or elements in an image and ' +
      'return a tight bounding box for each, in normalized coordinates (0..1, origin at top-left, x/w relative to width, y/h relative to height).',
  },
  model_4: {
    name: 'large language model (recombination)',
    defaultModel: 'sonnet',
    system:
      'You help graphic designers recombine reference elements into new design ideas for posters, illustrations, and graphics. ' +
      'You think in concrete, drawable objects and their spatial composition.',
  },
  model_5: {
    name: 'layout-conditioned image generation model',
    defaultModel: 'sonnet',
    system:
      'You act as a layout-conditioned image generator. You render a scene as a single self-contained SVG image. Every object you are ' +
      'given MUST be drawn inside its bounding box. Use simple shapes and paths, flat colors, and no text, no <script>, no external references, no <image> elements.',
  },
  model_6: {
    name: 'sketch style transfer model',
    defaultModel: 'haiku',
    system:
      'You act as a structure-preserving style transfer model. You convert an SVG image into a low-fidelity hand-drawn sketch: black or dark-grey ' +
      'outlines on a white background, no fills except light hatching, slightly imperfect strokes, same composition and object positions. ' +
      'Output a single self-contained SVG with no text, no <script>, no external references.',
  },
};
