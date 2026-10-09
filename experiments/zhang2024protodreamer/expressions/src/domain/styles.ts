import type { StyleId } from "./types";

/** style_1 — fixed set of rendering styles (selection categorical). */
export interface StyleDef {
  id: StyleId;
  label: string;
  /** Template merged with the global prompt by tool_3 compose. */
  template: string;
  /** Default layout/style control strengths for this style. */
  layout: number;
  style: number;
  swatch: string[];
}

export const STYLES: StyleDef[] = [
  {
    id: "masterplan",
    label: "Clean masterplan",
    template:
      "a crisp architectural masterplan rendering, top-down, soft shadows, muted natural palette, thin white outlines, legible paths",
    layout: 0.9,
    style: 0.5,
    swatch: ["#e9e4d8", "#9cc59a", "#d9897d", "#8fb3dc"],
  },
  {
    id: "watercolor",
    label: "Watercolour sketch",
    template:
      "a loose hand-drawn watercolour site plan, soft washes, irregular organic edges, light pencil linework, paper texture feel",
    layout: 0.7,
    style: 0.85,
    swatch: ["#f6efe0", "#a8cfa0", "#e7a594", "#9fc4e6"],
  },
  {
    id: "blueprint",
    label: "Blueprint",
    template:
      "a technical blueprint drawing, deep blue background, white and cyan line art, hatching for buildings, dashed paths",
    layout: 0.95,
    style: 0.8,
    swatch: ["#123a6b", "#ffffff", "#7fd3ff", "#2f5f9e"],
  },
  {
    id: "night",
    label: "Night view",
    template:
      "a night-time aerial render, dark surroundings, glowing windows and street lights, warm light pools, reflective water",
    layout: 0.85,
    style: 0.75,
    swatch: ["#10131f", "#ffd27a", "#2e5c8a", "#3a5a40"],
  },
  {
    id: "scandinavian",
    label: "Scandinavian minimal",
    template:
      "a minimalist Scandinavian landscape plan, pale timber tones, white surfaces, sparse birch trees, calm grey-green palette",
    layout: 0.85,
    style: 0.6,
    swatch: ["#f2efe9", "#c9b79c", "#a3b8a0", "#b9c6cf"],
  },
  {
    id: "tropical",
    label: "Lush tropical",
    template:
      "a vibrant tropical resort plan, dense palms and planting, turquoise water, warm sand paving, saturated colours",
    layout: 0.75,
    style: 0.8,
    swatch: ["#f3e1b6", "#1f9e6e", "#24c4c9", "#e8794a"],
  },
];

export function styleById(id: StyleId): StyleDef {
  const s = STYLES.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown style: ${id}`);
  return s;
}
