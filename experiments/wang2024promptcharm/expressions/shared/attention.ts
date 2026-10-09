import { GRID, type AttentionMap, type CrossAttention, type ExtractedAttention, type Token } from "./types.ts";

/** Tokenise a prompt into word tokens (deterministic; shared by client and server). */
export function tokenize(prompt: string): Token[] {
  const tokens: Token[] = [];
  const re = /[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(prompt))) {
    tokens.push({ index: tokens.length, text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return tokens;
}

/**
 * tool_3 extract: rasterise model_2's raw cross_attention regions into attention_maps
 * and compute token_saliency (share of total attention mass per token).
 */
export function extractAttention(ca: CrossAttention): ExtractedAttention {
  const raw: AttentionMap[] = ca.tokens.map((_, i) => {
    const map: number[][] = Array.from({ length: GRID }, () => new Array(GRID).fill(0));
    for (const r of ca.regions[i] ?? []) {
      const rx = Math.max(r.rx, 0.02);
      const ry = Math.max(r.ry, 0.02);
      for (let y = 0; y < GRID; y++) {
        for (let x = 0; x < GRID; x++) {
          const px = (x + 0.5) / GRID;
          const py = (y + 0.5) / GRID;
          const d = ((px - r.cx) / rx) ** 2 + ((py - r.cy) / ry) ** 2;
          map[y][x] += r.w * Math.exp(-d * 1.5); // soft Gaussian-like falloff
        }
      }
    }
    return map;
  });
  const mass = raw.map((m) => m.flat().reduce((a, b) => a + b, 0));
  const total = mass.reduce((a, b) => a + b, 0) || 1;
  const tokenSaliency = mass.map((v) => v / total);
  const attentionMaps = raw.map((m) => {
    const max = Math.max(...m.flat(), 1e-9);
    return m.map((row) => row.map((v) => v / max));
  });
  return { attentionMaps, tokenSaliency };
}

/** tool_1 extract (process 6): the attention map of the hovered token. */
export function attentionMapFor(maps: AttentionMap[], tokenIndex: number): AttentionMap | null {
  return maps[tokenIndex] ?? null;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * tool_4 match (process 6): tokens whose attention maps overlap most with the hovered token's map.
 * Returns token indices with similarity ≥ threshold, best first, at most k.
 */
export function relatedTokens(
  maps: AttentionMap[],
  saliency: number[],
  tokenIndex: number,
  k = 4,
  threshold = 0.6,
): { index: number; score: number }[] {
  const target = maps[tokenIndex]?.flat();
  if (!target) return [];
  return maps
    .map((m, i) => ({ index: i, score: i === tokenIndex || (saliency[i] ?? 0) < 1e-4 ? -1 : cosine(target, m.flat()) }))
    .filter((t) => t.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
