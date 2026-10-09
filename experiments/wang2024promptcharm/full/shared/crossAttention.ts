// cross_attention: the generator's raw token→element association, carried in the SVG as
// data-attn="tokenIndex:weight tokenIndex:weight" on drawn elements or groups.

export interface CrossAttention {
  tokens: string[];
  /** one entry per annotated element, in document order */
  elements: { element: number; weights: Record<number, number> }[];
}

const ATTN_RE = /data-attn\s*=\s*"([^"]*)"/g;

export function parseAttnValue(value: string, nTokens: number): Record<number, number> {
  const weights: Record<number, number> = {};
  for (const part of value.trim().split(/[\s,;]+/)) {
    const m = /^(\d+)\s*:\s*([0-9]*\.?[0-9]+)$/.exec(part);
    if (!m) continue;
    const i = Number(m[1]);
    const w = Number(m[2]);
    if (i >= 0 && i < nTokens && Number.isFinite(w) && w > 0) weights[i] = Math.max(weights[i] ?? 0, w);
  }
  return weights;
}

export function formatAttnValue(weights: Record<number, number>): string {
  return Object.entries(weights)
    .map(([i, w]) => `${i}:${Number(w.toFixed(3))}`)
    .join(" ");
}

/** Parse every data-attn annotation, dropping token indices outside the prompt. */
export function parseCrossAttention(svg: string, tokens: string[]): CrossAttention {
  const elements: CrossAttention["elements"] = [];
  let m: RegExpExecArray | null;
  let n = 0;
  ATTN_RE.lastIndex = 0;
  while ((m = ATTN_RE.exec(svg))) {
    elements.push({ element: n++, weights: parseAttnValue(m[1], tokens.length) });
  }
  return { tokens, elements };
}

/**
 * Runtime hook (process 7): scale the cross-attention of selected tokens by their factors.
 * Rewrites every data-attn annotation in the SVG so downstream explanations see the scaled attention.
 */
export function scaleCrossAttention(svg: string, nTokens: number, factors: Record<number, number>): string {
  if (!Object.keys(factors).length) return svg;
  return svg.replace(ATTN_RE, (_all, value: string) => {
    const w = parseAttnValue(value, nTokens);
    for (const [k, f] of Object.entries(factors)) {
      const i = Number(k);
      if (w[i] !== undefined) w[i] = w[i] * f;
    }
    for (const k of Object.keys(w)) if (w[Number(k)] <= 0) delete w[Number(k)];
    return `data-attn="${formatAttnValue(w)}"`;
  });
}
