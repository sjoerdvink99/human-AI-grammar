// Process 2 — [model match]: used_colors_1 + segments_1 + color_embedding_1 -> suggested_colors_1*
import { deltaE, hexToRgb, HEX_RE, nearestVocab } from '../shared/color';
import type { ColorEmbedding, MatchRequest, SuggestedColor } from '../shared/types';
import { callModel } from './model';

const cos = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

export function harmonyScore(hex: string, usedHex: string[], emb: ColorEmbedding): number {
  if (!usedHex.length) return 0;
  const v = emb.vectors[nearestVocab(hexToRgb(hex), emb.vocab)];
  return usedHex.reduce((s, u) => s + cos(v, emb.vectors[nearestVocab(hexToRgb(u), emb.vocab)]), 0) / usedHex.length;
}

/**
 * Enforces the representation: suggested colours are valid, distinct from the used colours and from each other,
 * and "go well with the colours already used" according to the embedding (ranked by harmony, clashing ones dropped).
 */
export function validateSuggestions(raw: unknown, req: MatchRequest, emb: ColorEmbedding): SuggestedColor[] {
  const list = (raw as { suggestions?: unknown[] })?.suggestions;
  if (!Array.isArray(list)) throw new Error('Model output has no "suggestions" array');
  const used = req.usedColors.map((u) => u.hex);
  const out: SuggestedColor[] = [];
  for (const item of list) {
    const s = item as { hex?: string; reason?: string };
    if (typeof s?.hex !== 'string' || !HEX_RE.test(s.hex)) continue;
    const hex = s.hex.toLowerCase();
    const rgb = hexToRgb(hex);
    if (used.some((u) => deltaE(rgb, hexToRgb(u)) < 10)) continue;
    if (out.some((o) => deltaE(rgb, hexToRgb(o.hex)) < 8)) continue;
    out.push({ hex, vocabId: emb.vocab[nearestVocab(rgb, emb.vocab)].id, harmony: harmonyScore(hex, used, emb), reason: String(s.reason ?? '') });
  }
  if (used.length) {
    out.sort((a, b) => b.harmony - a.harmony);
    const kept = out.filter((s) => s.harmony > -0.2);
    if (kept.length >= 3) return kept.slice(0, 10);
  }
  if (out.length < 3) throw new Error(`Only ${out.length} valid suggested colours`);
  return out.slice(0, 10);
}

export async function matchColors(req: MatchRequest, emb: ColorEmbedding): Promise<SuggestedColor[]> {
  const usedLines = req.usedColors.map((u) => {
    const k = nearestVocab(hexToRgb(u.hex), emb.vocab);
    return `${u.hex} (nearest ${emb.vocab[k].id}, covers ${u.area} px)`;
  });
  const system =
    'You are the colour embedding model of a mandala colouring assistant. Given the colours a person has already used ' +
    'and a learned colour embedding (cosine similarity = harmony), you match harmonious colours to complete the drawing. ' +
    'Reply with a single JSON object and nothing else.';
  const prompt = [
    'Colour embedding (vocabulary id, hex, unit vector):',
    ...emb.vocab.map((v, i) => `${v.id} ${v.hex} [${emb.vectors[i].map((x) => x.toFixed(2)).join(',')}]`),
    '',
    usedLines.length ? 'Colours already used on the drawing:' : 'No colours used yet (the drawing is blank).',
    ...usedLines,
    '',
    `Uncoloured segment groups to fill: ${req.segmentsToFill}.`,
    'Suggest 10 colours that go well with the used colours, ranked best first. Prefer colours whose embedding vectors ' +
      'are close to the used colours, include some lighter and darker values for contrast between neighbouring rings, ' +
      'and do not repeat a used colour. You may use any hex, not only vocabulary colours.',
    'Return {"suggestions": [{"hex": "#rrggbb", "reason": "<few words>"}, ...]}',
  ].join('\n');
  return validateSuggestions(await callModel({ system, prompt }), req, emb);
}
