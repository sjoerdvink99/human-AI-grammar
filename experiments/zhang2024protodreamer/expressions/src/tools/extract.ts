// tool_3 extract (part 2): split the requirements into a global prompt and one local
// prompt per colour mask. Deterministic keyword routing — no model involved.
import { CATEGORY_LABELS } from "../domain/materials";
import type { Category, ColorMask, LocalPrompt } from "../domain/types";

export const CATEGORY_KEYWORDS: Record<Category, string[]> = {
  building: ["building", "buildings", "house", "houses", "housing", "tower", "towers", "office", "offices", "apartment", "apartments", "roof", "roofs", "facade", "pavilion", "museum", "library", "school", "shop", "shops", "cafe", "storey", "floors", "hall"],
  greenery: ["tree", "trees", "green", "greenery", "park", "parks", "garden", "gardens", "lawn", "grass", "plant", "plants", "planting", "forest", "flowers", "meadow", "hedge", "vegetation", "shade"],
  water: ["water", "pond", "ponds", "lake", "river", "fountain", "fountains", "pool", "stream", "canal", "wetland", "waterfront"],
  road: ["road", "roads", "street", "streets", "path", "paths", "walkway", "walkways", "bike", "cycle", "cycling", "lane", "lanes", "parking", "traffic", "sidewalk", "pedestrian", "boulevard", "trail"],
  plaza: ["plaza", "plazas", "square", "squares", "courtyard", "paving", "paved", "market", "seating", "benches", "playground", "stage", "terrace", "open space", "gathering"],
};

const DEFAULT_LOCAL: Record<Category, string> = {
  building: "buildings with clear footprints and roofs",
  greenery: "green space with trees and planting",
  water: "a body of water with natural edges",
  road: "roads and footpaths connecting the site",
  plaza: "a paved public plaza",
};

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim().replace(/[.;!?]+$/, ""))
    .filter((s) => s.length > 0);
}

export function categoriesMentioned(sentence: string): Category[] {
  const lower = ` ${sentence.toLowerCase().replace(/[^a-z\s]/g, " ")} `;
  return (Object.keys(CATEGORY_KEYWORDS) as Category[]).filter((cat) =>
    CATEGORY_KEYWORDS[cat].some((kw) => lower.includes(` ${kw} `)),
  );
}

export interface PromptExtraction {
  globalPrompt: string;
  localPrompts: LocalPrompt[];
}

/**
 * A sentence that names a region present in the masks goes to that region's local prompt.
 * Every other sentence (including ones naming regions absent from the model) stays global.
 * Only regions that actually exist in color_masks get a local prompt.
 */
export function extractPrompts(requirements: string, colorMasks: ColorMask[]): PromptExtraction {
  const present = new Set(colorMasks.map((m) => m.category));
  const local: Record<string, string[]> = {};
  const global: string[] = [];
  for (const s of splitSentences(requirements)) {
    const cats = categoriesMentioned(s).filter((c) => present.has(c));
    if (cats.length === 0) global.push(s);
    else for (const c of cats) (local[c] ??= []).push(s);
  }
  const localPrompts: LocalPrompt[] = colorMasks.map((m) => ({
    category: m.category,
    text: local[m.category]?.length
      ? `${CATEGORY_LABELS[m.category]}: ${local[m.category].join("; ")}`
      : `${CATEGORY_LABELS[m.category]}: ${DEFAULT_LOCAL[m.category]}`,
  }));
  const globalPrompt = global.length
    ? `A site design scheme. ${global.join(". ")}.`
    : "A site design scheme for a small urban block.";
  return { globalPrompt, localPrompts };
}

/** True when a local prompt carries user-specified content (not the default). */
export function isUserSpecified(lp: LocalPrompt): boolean {
  return !lp.text.endsWith(DEFAULT_LOCAL[lp.category]);
}
