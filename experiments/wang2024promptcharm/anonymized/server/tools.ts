// Deterministic tool steps that run on the server (tool_1, tool_2).
import { splitKeywords } from '../src/lib/prompt.js';

/** r9: a record of the prompt database. */
export interface PromptRecord {
  id: string;
  prompt: string;
  svg?: string;
}

/** r10 row. */
export interface ModifierRow {
  modifier: string;
  category: Category;
  frequency: number;
}

export type Category = 'medium' | 'style' | 'lighting' | 'colour' | 'composition' | 'mood' | 'detail';

const CATEGORY_RULES: [Category, RegExp][] = [
  ['lighting', /\b(light|lighting|lit|glow|glowing|sunset|sunrise|golden hour|backlit|shadows?|rim|moonlight|neon lights?|volumetric|dusk|dawn)\b/i],
  ['colour', /\b(colou?rs?|colou?rful|palette|pastel|monochrome|vibrant|muted|teal|orange|pink|blue|green|purple|red|gold|black and white|sepia|neon)\b/i],
  ['medium', /\b(painting|watercolou?r|oil|ink|sketch|pencil|charcoal|gouache|photo|photograph|render|3d|illustration|vector|pixel art|papercut|paper cut|linocut|woodcut|mosaic|stained glass|claymation|isometric)\b/i],
  ['composition', /\b(close-?up|wide|angle|view|shot|portrait|landscape|centered|symmetry|symmetrical|panorama|aerial|top-?down|composition|framing|rule of thirds|minimal|minimalist)\b/i],
  ['detail', /\b(detailed|intricate|highly|sharp|4k|8k|hd|texture|textured|smooth|clean lines|bokeh|depth of field)\b/i],
  ['mood', /\b(moody|calm|serene|dreamy|eerie|whimsical|cozy|cosy|dramatic|peaceful|melancholic|mysterious|cheerful|epic|nostalgic|playful|tranquil)\b/i],
];

export function categorize(modifier: string): Category {
  for (const [cat, re] of CATEGORY_RULES) if (re.test(modifier)) return cat;
  return 'style';
}

/** tool_2 extract (process 2): r9* -> r10 tabular. Modifiers are every keyword after the subject. */
export function extractModifierTable(records: PromptRecord[]): ModifierRow[] {
  const counts = new Map<string, { text: string; n: number }>();
  for (const r of records) {
    const keys = splitKeywords(r.prompt).slice(1);
    for (const k of new Set(keys.map((x) => x.toLowerCase()))) {
      const prev = counts.get(k);
      counts.set(k, { text: prev?.text ?? k, n: (prev?.n ?? 0) + 1 });
    }
  }
  return [...counts.values()]
    .map(({ text, n }) => ({ modifier: text, category: categorize(text), frequency: n }))
    .sort((a, b) => b.frequency - a.frequency || a.modifier.localeCompare(b.modifier));
}

/** tool_1 select (process 2): r10 -> r11*, the most frequent modifiers, balanced across categories. */
export function selectTopModifiers(table: ModifierRow[], limit = 36): ModifierRow[] {
  const perCategory = Math.max(3, Math.ceil(limit / 7));
  const taken = new Map<Category, number>();
  const out: ModifierRow[] = [];
  for (const row of table) {
    const n = taken.get(row.category) ?? 0;
    if (n >= perCategory) continue;
    taken.set(row.category, n + 1);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export interface Match {
  term: string;
  score: number;
}

/**
 * tool_1 match (process 3): r13 + r14* -> r15* (similar modifiers, candidates to replace the selection)
 * and r16* (contrasting modifiers, candidates to push the image in another direction).
 */
export function matchModifiers(
  selected: string,
  selectedVector: number[],
  candidates: Record<string, number[]>,
  k = 6,
): { similar: Match[]; contrasting: Match[] } {
  const scored = Object.entries(candidates)
    .filter(([t]) => t.toLowerCase() !== selected.toLowerCase())
    .map(([term, v]) => ({ term, score: cosine(selectedVector, v) }))
    .sort((a, b) => b.score - a.score);
  const similar = scored.slice(0, k);
  const taken = new Set(similar.map((m) => m.term));
  const contrasting = scored.filter((m) => !taken.has(m.term)).reverse().slice(0, k);
  return { similar, contrasting };
}

/** tool_1 match (process 4): r18* search terms against r9* -> r19* images + r20* prompts. */
export function searchDatabase(records: PromptRecord[], terms: string[], limit = 24): PromptRecord[] {
  const ts = terms.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (!ts.length) return records.slice(0, limit);
  return records
    .map((r) => {
      const p = r.prompt.toLowerCase();
      const words = new Set(p.split(/[^a-z0-9]+/));
      let score = 0;
      for (const t of ts) {
        if (p.includes(t)) score += 2;
        else score += t.split(/\s+/).filter((w) => words.has(w)).length * 0.5;
      }
      return { r, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.r);
}
