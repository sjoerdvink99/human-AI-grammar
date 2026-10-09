// Validation of generative outputs before they reach the UI.
import { z } from "zod";
import type { Keywords, ScoredDescription } from "../shared/types.ts";

const kw = z.array(z.string().min(1).max(60)).min(1).max(8);
export const KeywordsSchema = z.object({
  theme: kw,
  content: kw,
  artStyle: kw,
  lighting: kw,
  colorPalette: kw,
  shotAngle: kw,
});

export const DescriptionItemSchema = z.object({
  title: z.string().min(1).max(80),
  description: z.string().min(40).max(1200),
});

/** Validate an array of n descriptions and attach the creative score used for each. */
export function validateDescriptions(raw: unknown, scores: number[]): ScoredDescription[] {
  const parsed = z.object({ descriptions: z.array(DescriptionItemSchema) }).parse(raw);
  if (parsed.descriptions.length < scores.length) {
    throw new Error(`expected ${scores.length} descriptions, got ${parsed.descriptions.length}`);
  }
  return scores.map((s, i) => ({ ...parsed.descriptions[i], creativeScore: s }));
}

export function validateKeywordsList(raw: unknown, n: number): Keywords[] {
  const parsed = z.object({ items: z.array(KeywordsSchema) }).parse(raw);
  if (parsed.items.length !== n) throw new Error(`expected ${n} keyword sets, got ${parsed.items.length}`);
  return parsed.items.map((k) => {
    const clean = {} as Keywords;
    for (const key of Object.keys(k) as (keyof Keywords)[]) {
      clean[key] = [...new Set(k[key].map((s) => s.trim().toLowerCase()).filter(Boolean))];
    }
    return clean;
  });
}

/**
 * Extract and sanitise SVG markup produced by the image model.
 * Removes scripts, event handlers, foreignObject and external references.
 */
export function sanitizeSvg(text: string): string {
  const match = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) throw new Error("model did not return SVG markup");
  let svg = match[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, "");
  svg = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
  svg = svg.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");
  svg = svg.replace(/(href|xlink:href)\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "");
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length < 200) throw new Error("SVG too small to be a concept image");
  return svg;
}
