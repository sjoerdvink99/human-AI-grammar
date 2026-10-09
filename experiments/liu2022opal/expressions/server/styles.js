// Fixed style lists named after the design's identifiers.

// default_generation_styles_1 — used by processes 4, 5, 6, 7, 14
export const DEFAULT_GENERATION_STYLES = [
  'flat vector illustration',
  'minimal line art',
  'bold editorial poster',
  'soft watercolor',
];

// default_explorer_styles_1 — offered in the style explorer (process 13)
export const DEFAULT_EXPLORER_STYLES = [
  'pop art',
  'art deco',
  'ukiyo-e woodblock print',
  'bauhaus geometric',
  'pixel art',
  'blueprint technical drawing',
  'stained glass',
  'paper cut-out collage',
];

// style_catalog_1 — source of the style knowledge base (process 8)
export const STYLE_CATALOG = [
  'art nouveau', 'art deco', 'bauhaus geometric', 'pop art', 'minimalism', 'cubism',
  'impressionism', 'expressionism', 'surrealism', 'ukiyo-e woodblock print', 'pixel art',
  'low poly', 'isometric illustration', 'flat vector illustration', 'line art', 'woodcut',
  'linocut', 'stained glass', 'mosaic', 'paper cut-out collage', 'constructivist propaganda poster',
  'swiss international typographic style', 'psychedelic 1960s poster', 'vaporwave', 'cyberpunk neon',
  'blueprint technical drawing', 'botanical scientific illustration', 'children\'s book illustration',
  'comic book halftone', 'film noir', 'memphis design', 'folk art', 'tribal pattern', 'chalkboard sketch',
  'soft watercolor', 'mid-century modern',
];

// Axes model_2 rates to produce style_embeddings / query / subject embeddings (32 dims).
export const EMBEDDING_AXES = [
  'dark or somber', 'bright or cheerful', 'calm or serene', 'energetic or dynamic',
  'playful or whimsical', 'serious or formal', 'nostalgic or historical', 'futuristic or technological',
  'natural or organic', 'urban or industrial', 'geometric or angular', 'soft or rounded',
  'detailed or intricate', 'simple or minimal', 'colorful or saturated', 'muted or monochrome',
  'realistic', 'abstract', 'handmade or textured', 'digital or crisp', 'ornamental or decorative',
  'political or protest', 'scientific or analytical', 'romantic or tender', 'mysterious or eerie',
  'luxurious or elegant', 'rough or gritty', 'childlike or innocent', 'violent or dramatic',
  'spiritual or mystical', 'commercial or advertising', 'traditional or cultural',
];
