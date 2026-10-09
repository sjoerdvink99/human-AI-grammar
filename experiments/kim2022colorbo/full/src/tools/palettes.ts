// tool_2 select: suggested_colors_1* (+ used_colors_1*) -> ai_palettes_1*
import { deltaE, hexToRgb, luma } from '../../shared/color';
import type { SuggestedColor } from '../../shared/types';

export interface AiPalette { name: string; colors: string[]; }

/**
 * Chooses several distinct palettes from the ranked suggestions to fill the uncoloured segments.
 * Each palette has up to `size` colours; strategies differ so the completed versions are varied.
 */
export function selectPalettes(suggested: SuggestedColor[], segmentsToFill: number, count = 4, size = 4): AiPalette[] {
  const hexes = suggested.map((s) => s.hex);
  const m = Math.max(1, Math.min(size, segmentsToFill, hexes.length));
  const take = (list: string[]) => list.slice(0, m);
  const strategies: AiPalette[] = [
    { name: 'Best match', colors: take(hexes) },
    { name: 'Alternating', colors: take([...hexes.filter((_, i) => i % 2 === 1), ...hexes.filter((_, i) => i % 2 === 0)]) },
    { name: 'Light to dark', colors: take(hexes.slice(0, Math.max(m, 6))).sort((a, b) => luma(hexToRgb(b)) - luma(hexToRgb(a))) },
    { name: 'High contrast', colors: maxContrast(hexes, m) },
    { name: 'Second choice', colors: take(hexes.slice(m).concat(hexes.slice(0, m))) },
  ];
  const out: AiPalette[] = [];
  for (const p of strategies) {
    const key = p.colors.join();
    if (!out.some((o) => o.colors.join() === key)) out.push(p);
    if (out.length === count) break;
  }
  return out;
}

function maxContrast(hexes: string[], m: number): string[] {
  if (!hexes.length) return [];
  const chosen = [hexes[0]];
  while (chosen.length < m) {
    let best = '', bd = -1;
    for (const h of hexes) {
      if (chosen.includes(h)) continue;
      const d = Math.min(...chosen.map((c) => deltaE(hexToRgb(c), hexToRgb(h))));
      if (d > bd) { bd = d; best = h; }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen;
}
