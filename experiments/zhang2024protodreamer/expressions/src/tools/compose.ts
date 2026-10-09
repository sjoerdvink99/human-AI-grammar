// tool_3 compose: merge the global prompt with the chosen style and derive control weights.
import { CATEGORIES } from "../domain/materials";
import { styleById } from "../domain/styles";
import type { Category, ColorMask, ControlWeights, LocalPrompt, StyleId } from "../domain/types";
import { isUserSpecified } from "./extract";

export interface Composition {
  styledPrompt: string;
  controlWeights: ControlWeights;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function composePrompt(
  globalPrompt: string,
  style: StyleId,
  localPrompts: LocalPrompt[],
  colorMasks: ColorMask[],
): Composition {
  const s = styleById(style);
  const styledPrompt = `${globalPrompt} Rendered as ${s.template}.`;
  const regions = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const m of colorMasks) {
    const lp = localPrompts.find((l) => l.category === m.category);
    // Base weight, raised when the user said something specific about this region,
    // and slightly raised for small regions so they are not drowned out.
    const w = 0.55 + (lp && isUserSpecified(lp) ? 0.3 : 0) + Math.max(0, 0.15 - m.areaFraction) ;
    regions[m.category] = round2(Math.min(1, w));
  }
  return {
    styledPrompt,
    controlWeights: { layout: s.layout, style: s.style, regions },
  };
}
