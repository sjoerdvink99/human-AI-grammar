// tool_2: weighted analogical distance computation (process 5, [tool_2 evaluate]).
import { OFBS_FIELDS, type OFBS } from '../shared/types.ts';

/**
 * Field weights. Analogies preserve function and change the surface (object, structure), so differences
 * in object and structure count most toward analogical distance.
 */
export const FIELD_WEIGHTS: Record<keyof OFBS, number> = {
  object: 0.4,
  function: 0.1,
  behavior: 0.2,
  structure: 0.3,
};

export function cosineDistance(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 1;
  const sim = dot / Math.sqrt(na * nb);
  return Math.max(0, Math.min(1, 1 - sim));
}

/**
 * idea_vectors -> computed_distance.
 * vectors: 8 vectors, the four OFBS fields of the source followed by the four of the derived idea.
 */
export function weightedAnalogicalDistance(vectors: number[][]): number {
  if (vectors.length !== 8) throw new Error('expected 8 idea vectors');
  let d = 0;
  OFBS_FIELDS.forEach((f, i) => {
    d += FIELD_WEIGHTS[f] * cosineDistance(vectors[i], vectors[i + 4]);
  });
  return Math.round(d * 1000) / 1000;
}

/** The texts model_2 embeds for one idea, in OFBS_FIELDS order. */
export function ideaFieldTexts(idea: OFBS): string[] {
  return OFBS_FIELDS.map((f) => `${f}: ${idea[f]}`);
}
