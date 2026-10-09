// tool_1: deterministic selection steps.
import { XMLValidator } from "fast-xml-parser";

function tokens(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean));
}

export function jaccard(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size && !B.size) return 1;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/** tool_1 select (P1.10): r10 headlines* + r11 scores* → r12 top distinct headlines*. */
export function selectTopTexts(texts: string[], scores: number[], k = 5, maxSimilarity = 0.6): string[] {
  const ranked = texts
    .map((t, i) => ({ t: t.trim(), s: scores[i] ?? 0 }))
    .filter((x) => x.t.length > 0)
    .sort((a, b) => b.s - a.s);
  const kept: string[] = [];
  for (const { t } of ranked) {
    if (kept.some((k2) => jaccard(k2, t) > maxSimilarity)) continue;
    kept.push(t);
    if (kept.length >= k) break;
  }
  return kept;
}

const FORBIDDEN = /<\s*(script|foreignObject|iframe|image)\b|\son[a-z]+\s*=|javascript:|href\s*=\s*(?!["']?#)/i;

/** Sanitizes one SVG string; returns null when invalid or unsafe. */
export function sanitizeSvg(raw: string, width: number, height: number): string | null {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return null;
  let svg = m[0];
  if (FORBIDDEN.test(svg)) return null;
  if (svg.length > 120_000 || svg.length < 80) return null;
  if (!/viewBox=/i.test(svg)) svg = svg.replace(/<svg/i, `<svg viewBox="0 0 ${width} ${height}"`);
  if (!/xmlns=/i.test(svg)) svg = svg.replace(/<svg/i, `<svg xmlns="http://www.w3.org/2000/svg"`);
  // Force explicit pixel size so the canvas compositor renders at poster resolution.
  svg = svg.replace(/<svg([^>]*)>/i, (_all, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height|preserveAspectRatio)\s*=\s*["'][^"']*["']/gi, "");
    return `<svg${cleaned} width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice">`;
  });
  // Browsers refuse to render malformed SVG, so require well-formed XML.
  if (XMLValidator.validate(svg) !== true) return null;
  return svg;
}

/** tool_1 select (P1.20 / P4.3): r21 backgrounds* → r22 valid, distinct backgrounds*. */
export function selectValidSvgs(svgs: string[], width: number, height: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of svgs) {
    const s = sanitizeSvg(raw, width, height);
    if (!s) continue;
    const key = s.replace(/\s+/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}
