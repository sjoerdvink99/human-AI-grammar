// Shared types between client and server. Names trace to design.json identifiers.

/** keywords / *_keywords: key visual elements grouped by six facets. */
export interface Keywords {
  theme: string[];
  content: string[];
  artStyle: string[];
  lighting: string[];
  colorPalette: string[];
  shotAngle: string[];
}

export const KEYWORD_FACETS: { key: keyof Keywords; label: string }[] = [
  { key: "theme", label: "Theme" },
  { key: "content", label: "Content" },
  { key: "artStyle", label: "Art style" },
  { key: "lighting", label: "Lighting & atmosphere" },
  { key: "colorPalette", label: "Color palette" },
  { key: "shotAngle", label: "Shot angle" },
];

/** One generated concept description, tagged with the creative score used for it. */
export interface ScoredDescription {
  title: string;
  description: string;
  creativeScore: number;
}

/** reference_images: web image search result. */
export interface RefImage {
  id: string;
  title: string;
  thumbUrl: string;
  fullUrl: string;
  sourceUrl: string;
  credit?: string;
}

export interface SearchPage {
  images: RefImage[];
  nextOffset: number | null;
}

/** Number of outputs per generation kind (design: eight ideas; five refinement variations). */
export const COUNTS = {
  brainstorm: 8,
  imageBrainstorm: 8,
  nextScene: 8,
  combine: 5,
  refine: 5,
} as const;

/** creative_scores: evenly spaced creativity levels in [0,1] between a low and high bound. */
export function creativeScores(low: number, high: number, n: number): number[] {
  const lo = Math.max(0, Math.min(1, Math.min(low, high)));
  const hi = Math.max(0, Math.min(1, Math.max(low, high)));
  if (n <= 1) return [Number(((lo + hi) / 2).toFixed(2))];
  return Array.from({ length: n }, (_, i) => Number((lo + ((hi - lo) * i) / (n - 1)).toFixed(2)));
}
