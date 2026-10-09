// tool_2: cosine similarity retrieval (deterministic).
import type { Persona, PersonaScore } from '../../shared/types.ts';

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** tool_2 match: keyword_embedding + persona_embeddings* -> persona_scores* */
export function scorePersonas(keywordEmbedding: number[], personaEmbeddings: number[][], personas: Persona[]): PersonaScore[] {
  return personas.map((p, i) => ({ personaId: p.id, score: cosine(keywordEmbedding, personaEmbeddings[i]) }));
}

/** tool_2 select: persona_scores* + personas* -> selected_personas* (top k) */
export function selectPersonas(scores: PersonaScore[], personas: Persona[], k: number): Persona[] {
  const byId = new Map(personas.map((p) => [p.id, p]));
  return [...scores].sort((a, b) => b.score - a.score).slice(0, k).map((s) => byId.get(s.personaId)!).filter(Boolean);
}
