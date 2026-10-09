// tool_1: similarity and quality filtering (deterministic).
import { cosine } from './embed.ts';
import type { Layout } from '../src/types.ts';

/** tool_1 select: drop near-duplicate descriptions (by embedding cosine) and malformed ones. */
export function filterDescriptions(
  candidates: string[],
  embeddings: number[][],
  opts: { threshold?: number; max?: number } = {},
): { kept: number[]; dropped: { index: number; reason: string }[] } {
  const threshold = opts.threshold ?? 0.82;
  const max = opts.max ?? 4;
  const kept: number[] = [];
  const dropped: { index: number; reason: string }[] = [];
  candidates.forEach((text, i) => {
    const words = text.trim().split(/\s+/).length;
    if (words < 6) return dropped.push({ index: i, reason: 'too short' });
    if (words > 120) return dropped.push({ index: i, reason: 'too long' });
    const dup = kept.find((k) => cosine(embeddings[k], embeddings[i]) >= threshold);
    if (dup !== undefined) return dropped.push({ index: i, reason: `near-duplicate of #${dup + 1}` });
    if (kept.length >= max) return dropped.push({ index: i, reason: 'over limit' });
    kept.push(i);
  });
  return { kept, dropped };
}

const UNSAFE = /<script|<foreignObject|\son[a-z]+\s*=|javascript:|<iframe|<image[^>]+href\s*=\s*["']https?:/i;

export interface ImageCheck {
  ok: boolean;
  reasons: string[];
  score: number;
}

/** Quality check of one generated SVG against the layout it was conditioned on. */
export function checkImage(svg: string, layout: Layout): ImageCheck {
  const reasons: string[] = [];
  const s = svg.trim();
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) reasons.push('not a complete SVG');
  if (UNSAFE.test(s)) reasons.push('unsafe content');
  if (s.length > 250_000) reasons.push('too large');
  if (!/viewBox\s*=\s*["']\s*0\s+0\s+800\s+600\s*["']/i.test(s)) reasons.push('wrong viewBox');
  const shapes = (s.match(/<(path|circle|ellipse|rect|polygon|polyline|line)\b/gi) ?? []).length;
  if (shapes < 6) reasons.push('too few shapes');
  // Layout adherence: each element box should have a matching group id="el-<id>".
  const elements = layout.filter((b) => b.kind === 'element');
  const present = elements.filter((b) => new RegExp(`id\\s*=\\s*["']el-${b.id}["']`).test(s)).length;
  const coverage = elements.length ? present / elements.length : 1;
  if (coverage < 0.5) reasons.push(`only ${present}/${elements.length} layout elements drawn`);
  const score = coverage * 0.6 + Math.min(shapes, 60) / 100;
  return { ok: reasons.length === 0, reasons, score };
}

function shingles(svg: string): Set<string> {
  const toks = svg.replace(/\d+(\.\d+)?/g, (n) => String(Math.round(Number(n) / 20))).split(/[\s<>"=/]+/);
  const out = new Set<string>();
  for (let i = 0; i + 4 <= toks.length; i++) out.add(toks.slice(i, i + 4).join(' '));
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
}

/** tool_1 select: keep valid, safe, layout-following, non-duplicate images. */
export function filterImages(
  candidates: string[],
  layout: Layout,
): { kept: string[]; dropped: { index: number; reasons: string[] }[] } {
  const checks = candidates.map((c) => checkImage(c, layout));
  const order = checks.map((_, i) => i).sort((a, b) => checks[b].score - checks[a].score);
  const kept: number[] = [];
  const keptSh: Set<string>[] = [];
  const dropped: { index: number; reasons: string[] }[] = [];
  for (const i of order) {
    if (!checks[i].ok) {
      dropped.push({ index: i, reasons: checks[i].reasons });
      continue;
    }
    const sh = shingles(candidates[i]);
    if (keptSh.some((k) => jaccard(k, sh) > 0.85)) {
      dropped.push({ index: i, reasons: ['near-duplicate'] });
      continue;
    }
    kept.push(i);
    keptSh.push(sh);
  }
  return { kept: kept.map((i) => candidates[i]), dropped };
}
