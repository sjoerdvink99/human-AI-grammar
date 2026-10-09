/** Deterministic tool_1 / tool_2 steps on the server: composing model inputs, matching, validation. */
import type { IdeaBoard, GenSettings } from '../shared/types.js';

// ---------- P1: tool_1 compose r1 -> r2 ----------
export function composeIdeationPrompt(theme: string): string {
  return `Theme: "${theme}"\n\nBrainstorm 8 distinct, concrete visual subjects or scenes that fit this theme and could be drawn as a single illustration. ` +
    `Vary subject, setting and mood. Each idea is a short phrase of at most 12 words.\n` +
    `Return JSON: {"ideas": ["...", ...]}`;
}

// ---------- P2: tool_1 compose r3+r4+r5+r6 -> r7 ----------
export interface RevisionRequest { theme: string; ideas: string[]; chosen: string; feedback: string }
export function composeRevisionRequest(board: IdeaBoard, chosen: string, feedback: string): RevisionRequest {
  return { theme: board.theme, ideas: board.ideas, chosen, feedback };
}

// ---------- P5: tool_1 compose r5+r11+r13* -> r14* ----------
export function composePromptRequests(idea: string, description: string, references: string[]): string[] {
  return references.map((ref) =>
    `Subject idea: ${idea}\nWhat the user wants: ${description || '(no extra description)'}\n` +
    `Reference prompt (borrow its style and structure, not its subject): ${ref}`);
}

// ---------- P8: tool_1 compose r16+r26 -> r27 ----------
export function composeImageRefineRequest(prompt: string, chosen: string[], negative: string): string {
  return `Current image prompt: ${prompt}\n` +
    `The user looked at a generated image and wants the next images to include or emphasize: ${chosen.join('; ')}\n` +
    (negative ? `Things to avoid (already handled separately, do not include them): ${negative}\n` : '') +
    `Rewrite the prompt so it incorporates these aspects while keeping the subject.`;
}

// ---------- P14: tool_1 compose r16+r43+r18* -> r44 ----------
export function composeClusterRefineRequest(prompt: string, terms: string[], direction: 'more' | 'less'): string {
  return `Current image prompt: ${prompt}\n` +
    `The user selected a cluster of generated images described by: ${terms.join(', ')}.\n` +
    (direction === 'more'
      ? `Rewrite the prompt so that future images move TOWARD these qualities.`
      : `Rewrite the prompt so that future images move AWAY from these qualities (describe the alternative positively).`);
}

// ---------- tool_2 match: nearest neighbours by cosine similarity ----------
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
export function topK(query: number[], items: { text: string; vec: number[] }[], k: number) {
  return items
    .map((it) => ({ text: it.text, score: cosine(query, it.vec) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// ---------- validators for generative outputs ----------
export function asStringArray(v: unknown, key: string, min = 1): string[] {
  const arr = (v as Record<string, unknown>)?.[key];
  if (!Array.isArray(arr)) throw new Error(`expected "${key}" array`);
  const out = arr.map((s) => String(s).trim()).filter(Boolean);
  if (out.length < min) throw new Error(`"${key}" has too few items`);
  return out;
}

export function asVectors(v: unknown, n: number, dims: number): number[][] {
  const arr = (v as { vectors?: unknown })?.vectors;
  if (!Array.isArray(arr) || arr.length !== n) throw new Error(`expected ${n} vectors`);
  return arr.map((row) => {
    if (!Array.isArray(row) || row.length !== dims) throw new Error(`vector must have ${dims} numbers`);
    return row.map((x) => Math.max(0, Math.min(1, Number(x) || 0)));
  });
}

/** Keep only keywords from the fixed vocabulary r17 (constraint enforced, not only prompted). */
export function restrictToVocabulary(keywords: unknown, vocabulary: string[]): string[] {
  if (!Array.isArray(keywords)) return [];
  const lower = new Map(vocabulary.map((w) => [w.toLowerCase(), w]));
  const out: string[] = [];
  for (const k of keywords) {
    const hit = lower.get(String(k).toLowerCase().trim());
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/** Validate and sanitize a generated SVG (r21 item). */
export function sanitizeSvg(raw: unknown): string {
  let svg = String(raw ?? '').trim();
  const m = svg.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('no <svg> element in output');
  svg = m[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/viewBox/i.test(svg)) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 256 256"');
  if (svg.length > 40_000) throw new Error('svg too large');
  return svg;
}

export function describeSettings(s: GenSettings): string {
  const bg = s.background === 'scene' ? 'a full scene background' : `a ${s.background} solid background`;
  return `Style: ${s.style}. Background: ${bg}.`;
}
