// Fixed concept axes that define the embedding spaces used by model_2 and model_6.
// The CLI-only constraint means no native embedding endpoint is available, so the
// "embedding models" rate inputs on these interpretable axes (0..1) instead.

/** model_2: text embedding space for Kansei (emotion) words */
export const KANSEI_AXES = [
  "sporty",
  "elegant",
  "aggressive",
  "calm",
  "futuristic",
  "classic",
  "luxurious",
  "practical",
  "cute",
  "rugged",
  "sleek",
  "bold",
  "minimal",
  "warm",
  "playful",
  "powerful",
] as const;

/** model_6: shared vision-language space; comparison modes use slices of it */
export const VISUAL_AXES = {
  shape: [
    "boxy",
    "rounded",
    "wedge_profile",
    "low_slung",
    "tall_stance",
    "long_hood",
    "fastback_roofline",
    "pronounced_fenders",
    "slim_lights",
    "large_grille",
    "large_wheels",
    "compact_proportions",
  ],
  color: [
    "dark_body",
    "light_body",
    "saturated_color",
    "warm_hue",
    "cool_hue",
    "metallic_sheen",
    "monochrome",
    "contrasting_accents",
  ],
  texture: [
    "glossy",
    "matte",
    "chrome_details",
    "smooth_surfaces",
    "sharp_creases",
    "layered_panels",
    "mesh_or_pattern",
    "minimal_detailing",
  ],
  impression: ["sporty", "elegant", "aggressive", "calm", "futuristic", "classic", "luxurious", "rugged"],
} as const;

export const ALL_VISUAL_AXES: string[] = [
  ...VISUAL_AXES.shape,
  ...VISUAL_AXES.color,
  ...VISUAL_AXES.texture,
  ...VISUAL_AXES.impression,
];

/** indices of the full visual vector used by each comparison_mode */
export function axisIndicesForMode(mode: "general" | "shape" | "color" | "texture"): number[] {
  if (mode === "general") return ALL_VISUAL_AXES.map((_, i) => i);
  const names = VISUAL_AXES[mode] as readonly string[];
  return names.map((n) => ALL_VISUAL_AXES.indexOf(n));
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}
