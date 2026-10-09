// Process 3 — [model_2 assign]: entity_pair_1 (+ transcript_1 context) → recommended_classes_1 (top 3)
import { callModel, parseJsonReply } from './llm';
import { RELATION_CLASSES, RELATION_INFO, isRelationClass } from '../shared/relations';
import { occursIn, splitSentences } from '../shared/text';
import type { RecommendedClass } from '../shared/types';

const SYSTEM = `You are model_2, a relation classifier. Given a head concept, a tail concept, and lecture context,
you score how well each relation class from a fixed set describes "head -> tail". Respond with JSON only.`;

export function contextSentences(transcript: string, head: string, tail: string, max = 6): string[] {
  const sents = splitSentences(transcript);
  const both = sents.filter((s) => occursIn(head, s.text) && occursIn(tail, s.text));
  const either = sents.filter((s) => occursIn(head, s.text) !== occursIn(tail, s.text));
  return [...both, ...either].slice(0, max).map((s) => s.text);
}

export async function classifyRelation(transcript: string, head: string, tail: string): Promise<RecommendedClass[]> {
  const classes = RELATION_CLASSES.map((c) => `- ${c}: ${RELATION_INFO[c].description}`).join('\n');
  const context = contextSentences(transcript, head, tail);
  const prompt = `Relation classes:
${classes}

Head: "${head}"
Tail: "${tail}"
Lecture context:
${context.length ? context.map((s) => `- ${s}`).join('\n') : '- (no sentence mentions these concepts)'}

Return the three most likely classes for "head -> tail", best first, with probabilities summing to at most 1:
{"classes": [{"relation": "<class>", "score": 0.0}, ...]}`;

  const reply = await callModel({ system: SYSTEM, prompt });
  const raw = parseJsonReply<{ classes?: unknown }>(reply);
  return validateClasses(raw.classes);
}

/** Enforce: exactly 3 distinct labels from the fixed set. */
export function validateClasses(raw: unknown): RecommendedClass[] {
  const out: RecommendedClass[] = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    const rel = (c as { relation?: unknown })?.relation;
    const score = Number((c as { score?: unknown })?.score);
    if (!isRelationClass(rel) || out.some((o) => o.relation === rel)) continue;
    out.push({ relation: rel, score: Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0 });
  }
  for (const rel of RELATION_CLASSES) {
    if (out.length >= 3) break;
    if (!out.some((o) => o.relation === rel)) out.push({ relation: rel, score: 0 });
  }
  return out.slice(0, 3);
}
