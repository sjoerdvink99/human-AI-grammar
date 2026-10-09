// Process 1 — Map Rubric to Essay Evidence
import { callModel } from '../llm.ts';
import type { Consideration, Essay, EvidenceSpan, Rubric } from '../../shared/types.ts';

/** model_1 decompose~ : rubric_1 → considerations_1* */
export async function decomposeRubric(rubric: Rubric): Promise<Consideration[]> {
  const rubricText = rubric.criteria
    .map(
      (c) =>
        `[${c.id}] ${c.name} (max ${c.maxPoints}): ${c.description}\n` +
        c.levels.map((l) => `   - ${l.points} ${l.label}: ${l.descriptor}`).join('\n'),
    )
    .join('\n');
  const out = await callModel<{ considerations: { criterionId: string; question: string }[] }>({
    role: 'model_1 decompose',
    system:
      'You help essay graders. Break each rubric criterion into 2–4 concrete guiding questions a grader would ask ' +
      'while looking for evidence in a student essay. Each question must be answerable by pointing at specific ' +
      'sentences. Keep each question under 20 words. Use the exact criterion ids given.',
    prompt: `RUBRIC: ${rubric.title}\n${rubricText}`,
    schema: {
      type: 'object',
      properties: {
        considerations: {
          type: 'array',
          items: {
            type: 'object',
            properties: { criterionId: { type: 'string' }, question: { type: 'string' } },
            required: ['criterionId', 'question'],
          },
        },
      },
      required: ['considerations'],
    },
  });
  const ids = new Set(rubric.criteria.map((c) => c.id));
  const valid = (out.considerations ?? []).filter((c) => ids.has(c.criterionId) && c.question?.trim());
  // Every criterion must have at least one consideration; fall back to the criterion itself.
  for (const c of rubric.criteria) {
    if (!valid.some((v) => v.criterionId === c.id)) valid.push({ criterionId: c.id, question: `Where does the essay show: ${c.name}?` });
  }
  const order = rubric.criteria.map((c) => c.id);
  valid.sort((a, b) => order.indexOf(a.criterionId) - order.indexOf(b.criterionId));
  return valid.map((v, i) => ({ id: `q${i + 1}`, criterionId: v.criterionId, question: v.question.trim() }));
}

/** model_1 extract : considerations_1* + essays_1* → evidence_spans_1* (per essay) */
export async function extractEvidence(essay: Essay, considerations: Consideration[]): Promise<EvidenceSpan[]> {
  const qs = considerations.map((c) => `${c.id}: ${c.question}`).join('\n');
  const sents = essay.sentences.map((s, i) => `S${i}: ${s}`).join('\n');
  const out = await callModel<{ evidence: { considerationId: string; sentenceIndex: number; rationale: string }[] }>({
    role: 'model_1 extract',
    system:
      'You locate rubric evidence in student essays. For each guiding question, list the sentences (by index) that ' +
      'directly address it — whether well or poorly. Only cite sentences that are genuinely relevant; it is fine for a ' +
      'question to have no evidence. Give a one-line rationale for each. Do not invent sentence indices.',
    prompt: `GUIDING QUESTIONS:\n${qs}\n\nESSAY "${essay.title}" (sentences numbered):\n${sents}`,
    schema: {
      type: 'object',
      properties: {
        evidence: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              considerationId: { type: 'string' },
              sentenceIndex: { type: 'integer' },
              rationale: { type: 'string' },
            },
            required: ['considerationId', 'sentenceIndex', 'rationale'],
          },
        },
      },
      required: ['evidence'],
    },
  });
  // Validation: evidence spans must be real sentences of this essay and refer to known considerations.
  const qids = new Set(considerations.map((c) => c.id));
  const seen = new Set<string>();
  const spans: EvidenceSpan[] = [];
  for (const e of out.evidence ?? []) {
    const idx = Number(e.sentenceIndex);
    const key = `${e.considerationId}:${idx}`;
    if (!qids.has(e.considerationId) || !Number.isInteger(idx) || idx < 0 || idx >= essay.sentences.length || seen.has(key)) continue;
    seen.add(key);
    spans.push({ essayId: essay.id, considerationId: e.considerationId, sentenceIndex: idx, text: essay.sentences[idx], rationale: e.rationale ?? '' });
  }
  return spans;
}
