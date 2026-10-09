import { z } from 'zod';
import { callModelJson } from './model.ts';
import { RELATION_CLASSES, isRelationClass, type RecommendedClass, type CandidateRelation } from '../src/types.ts';

// [model_2 assign]: transcript_1 + candidate_relations_1 + knowledge_graph_1 + entity_pair_1 -> recommended_classes_1*

const SYSTEM = `You are model_2, a relation classifier. Given two concepts from a transcript, you choose which
relation classes from a fixed set describe how the first concept relates to the second. You reply with
JSON only, no prose.`;

const Schema = z.object({
  recommendations: z.array(
    z.object({
      relationClass: z.string(),
      confidence: z.number().min(0).max(1).catch(0.5),
      rationale: z.string().default(''),
    }),
  ),
});

export interface RecommendInput {
  transcript: string;
  source: { name: string; description: string };
  target: { name: string; description: string };
  candidateEvidence: CandidateRelation[]; // candidate_relations edges between the pair
  existingRelations: string[]; // knowledge_graph edges touching the pair, as text
}

export async function recommendClasses(input: RecommendInput): Promise<RecommendedClass[]> {
  const transcript = input.transcript.length > 30000 ? input.transcript.slice(0, 30000) + '\n[…truncated]' : input.transcript;
  const prompt = `Transcript:
"""
${transcript}
"""

Source concept: ${input.source.name} — ${input.source.description}
Target concept: ${input.target.name} — ${input.target.description}

Relations extracted earlier between these two concepts:
${input.candidateEvidence.map((r) => `- ${r.label} (evidence: "${r.evidence}")`).join('\n') || '- none'}

Relations already in the knowledge graph touching these concepts:
${input.existingRelations.map((r) => `- ${r}`).join('\n') || '- none'}

Allowed relation classes (read as "SOURCE <class> TARGET"):
${RELATION_CLASSES.join(', ')}

Return JSON: {"recommendations": [{"relationClass": "<one allowed class>", "confidence": 0.0-1.0, "rationale": "one sentence citing the transcript"}]}
Give 1 to 3 recommendations ordered by confidence.`;

  return callModelJson({ system: SYSTEM, prompt }, (raw) => {
    const parsed = Schema.parse(raw);
    // Enforce the fixed category set here, not only in the prompt.
    const seen = new Set<string>();
    const out = parsed.recommendations
      .filter((r) => isRelationClass(r.relationClass) && !seen.has(r.relationClass) && seen.add(r.relationClass))
      .map((r) => ({ relationClass: r.relationClass as RecommendedClass['relationClass'], confidence: r.confidence, rationale: r.rationale }))
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 3);
    if (out.length === 0) throw new Error('No valid relation class in recommendations');
    return out;
  });
}
