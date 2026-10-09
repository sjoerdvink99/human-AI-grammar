// Model operations of the design. One prompt per operation, built only from the
// representations in the state that precedes it.
import { z } from 'zod';
import { callModel } from './provider.ts';
import { sanitizeSvg } from './svg.ts';
import {
  ConceptSchema,
  COPY_LIMITS,
  RELEVANCE,
  VECTOR_DIMENSIONS,
  type Attributes,
  type Concept,
  type ConceptType,
  type CopyFormat,
  type Idea,
  type IdeaVector,
  type Refinement,
  type Selection,
  type Source,
  type SourceLabels,
  type VisualStyle,
} from '../shared/types.ts';

const MODEL_1_SYSTEM =
  'You are a creative strategist inside a concept-development tool. Answer only with the requested JSON. ' +
  'Be concrete and specific; avoid generic marketing filler.';
const MODEL_2_SYSTEM =
  'You are a careful analyst who rates ideas on fixed attributes. Answer only with the requested JSON. ' +
  'Use the full 0-1 range and differentiate between ideas.';
const MODEL_3_SYSTEM =
  'You are an illustrator who draws with hand-written SVG. Answer only with the requested JSON. ' +
  'Produce clean, self-contained SVG using only basic shapes, paths, gradients and groups. No text elements, no images, no scripts.';

function describeSelections(selections: Selection[]): string {
  return selections
    .map(
      (s, i) =>
        `[${s.sourceId}] (${i + 1}) ${s.title}\n  ${s.snippet}\n  theme: ${s.label.theme}; keywords: ${s.label.keywords.join(', ')}; relevance: ${s.label.relevance}`,
    )
    .join('\n');
}

// P1 [model_1 assign]: r3* + r2 → r4_1
export async function assignLabels(sources: Source[], brief: string): Promise<SourceLabels> {
  const schema = z.object({
    labels: z.array(
      z.object({
        sourceId: z.string(),
        theme: z.string().min(1).max(60),
        keywords: z.array(z.string().min(1).max(40)).min(1).max(6),
        relevance: z.enum(RELEVANCE),
      }),
    ),
  });
  const prompt = `Project brief:\n${brief}\n\nSources:\n${sources
    .map((s) => `[${s.id}] ${s.title}: ${s.snippet}`)
    .join('\n')}\n\nFor EVERY source, assign: a short theme (2-4 words), 2-5 keywords, and its relevance to the brief (high, medium or low). Use the exact source ids.`;
  const out = await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt, schema });
  const labels: SourceLabels = {};
  for (const l of out.labels) {
    if (sources.some((s) => s.id === l.sourceId)) labels[l.sourceId] = { theme: l.theme, keywords: l.keywords, relevance: l.relevance };
  }
  // Every source must carry a label; any the model skipped get an explicit placeholder the human can edit.
  for (const s of sources) {
    if (!labels[s.id]) labels[s.id] = { theme: 'unlabelled', keywords: [s.title.split(' ')[0] || 'source'], relevance: 'low' };
  }
  return labels;
}

// P2 [model_1 generate]~: r5* + r2 + r6_1 → r7*
export async function generateIdeas(selections: Selection[], brief: string, conceptType: ConceptType, count = 8): Promise<Idea[]> {
  const schema = z.object({
    ideas: z
      .array(
        z.object({
          title: z.string().min(1).max(120),
          summary: z.string().min(1).max(800),
          rationale: z.string().min(1).max(600),
          sourceIds: z.array(z.string()),
        }),
      )
      .min(3),
  });
  const prompt = `Project brief:\n${brief}\n\nConcept type: ${conceptType}\n\nSelected inspiration sources:\n${describeSelections(selections)}\n\nGenerate ${count} distinct ${conceptType} ideas for the brief. Make them deliberately different from each other (different angles, audiences, mechanisms). Each idea has a short title, a 2-3 sentence summary, a one-sentence rationale explaining how the sources inspired it, and sourceIds listing the ids of the sources it draws on.`;
  const out = await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt, schema });
  const valid = new Set(selections.map((s) => s.sourceId));
  const stamp = Date.now().toString(36);
  return out.ideas.slice(0, count).map((idea, i) => ({
    id: `idea-${stamp}-${i}`,
    ...idea,
    sourceIds: idea.sourceIds.filter((id) => valid.has(id)),
  }));
}

// P2 [model_2 translate]: r5* + r6_1 + r7* → r8*
export async function translateIdeas(ideas: Idea[], conceptType: ConceptType, selections: Selection[]): Promise<IdeaVector[]> {
  const schema = z.object({
    ratings: z.array(
      z.object({
        ideaId: z.string(),
        ...Object.fromEntries(VECTOR_DIMENSIONS.map((d) => [d, z.number().min(0).max(1)])),
      }),
    ),
  });
  const prompt = `Concept type: ${conceptType}\nInspiration themes: ${[...new Set(selections.map((s) => s.label.theme))].join(', ')}\n\nIdeas:\n${ideas
    .map((i) => `[${i.id}] ${i.title}: ${i.summary}`)
    .join('\n')}\n\nRate every idea from 0 to 1 on each attribute: ${VECTOR_DIMENSIONS.join(', ')}. "novelty" means how unexpected it is compared with the inspiration themes and typical ${conceptType}s. Use the exact idea ids.`;
  const out = await callModel({ role: 'model_2', system: MODEL_2_SYSTEM, prompt, schema });
  const byId = new Map(out.ratings.map((r) => [r.ideaId as string, r as Record<string, unknown>]));
  return ideas.map((idea) => {
    const r = byId.get(idea.id);
    return { ideaId: idea.id, values: VECTOR_DIMENSIONS.map((d) => (r && typeof r[d] === 'number' ? (r[d] as number) : 0.5)) };
  });
}

// P3/P5 [model_1 modify]~: r11_2 + r12 → r11 (and r14_2 + r12 → r14)
export async function refineIdea(idea: Idea, refinement: Refinement): Promise<Idea> {
  const schema = z.object({
    title: z.string().min(1).max(120),
    summary: z.string().min(1).max(800),
    rationale: z.string().min(1).max(600),
  });
  const current = { title: idea.title, summary: idea.summary, rationale: idea.rationale };
  const out = await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt: refinePrompt('idea', current, refinement), schema });
  return { ...idea, ...applyKeep(current, out, refinement.keep) };
}

export async function refineConcept(concept: Concept, refinement: Refinement): Promise<Concept> {
  const out = await callModel({
    role: 'model_1',
    system: MODEL_1_SYSTEM,
    prompt: refinePrompt('concept', concept, refinement),
    schema: ConceptSchema,
  });
  return applyKeep(concept, out, refinement.keep);
}

function refinePrompt(kind: string, current: object, r: Refinement): string {
  return `Current ${kind} (JSON):\n${JSON.stringify(current, null, 2)}\n\nRefinement request:\n- target: ${r.target}\n- direction: ${r.direction}\n- keep unchanged: ${
    r.keep.length ? r.keep.join(', ') : '(nothing specified)'
  }\n\nReturn the full revised ${kind} with the same fields. ${
    r.target === 'whole' ? 'Revise it as a whole.' : `Change mainly the "${r.target}" field; adjust others only if needed for consistency.`
  } Fields listed as "keep unchanged" must be returned verbatim.`;
}

/** The "keep" constraint is enforced in code, not only in the prompt. */
function applyKeep<T extends object>(before: T, after: T, keep: string[]): T {
  const result = { ...after } as Record<string, unknown>;
  for (const k of keep) if (k in before) result[k] = (before as Record<string, unknown>)[k];
  return result as T;
}

// P4 [model_1 generate]~: r5* + r2 + r6_2 + r13 → r14
export async function generateConcept(
  selections: Selection[],
  brief: string,
  conceptType: ConceptType,
  attributes: Attributes,
): Promise<Concept> {
  const prompt = `Project brief:\n${brief}\n\nConcept type: ${conceptType}\n\nAttributes assigned by the designer (must be respected):\n- audience: ${
    attributes.audience || '(open)'
  }\n- tone: ${attributes.tone || '(open)'}\n- key message: ${attributes.keyMessage || '(open)'}\n- must include: ${
    attributes.mustInclude || '(nothing specific)'
  }\n\nSelected inspiration sources:\n${describeSelections(selections)}\n\nDevelop ONE well-rounded ${conceptType} concept: a title, a tagline, a description (one paragraph), the audience, the tone, and 3-6 key elements.`;
  const out = await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt, schema: ConceptSchema });
  // Human-assigned labels win over whatever the model wrote for those fields.
  return {
    ...out,
    audience: attributes.audience.trim() || out.audience,
    tone: attributes.tone.trim() || out.tone,
  };
}

// P6/P7 [model_3 generate]~: r11 + r15 → r16 (and r14 + r15 → r16)
export async function generateIllustration(subject: { title: string; text: string }, style: VisualStyle): Promise<string> {
  const schema = z.object({ svg: z.string().min(40) });
  const prompt = `Draw an illustration for this concept.\nTitle: ${subject.title}\nDescription: ${subject.text}\n\nStyle: ${style}.\nRequirements: a single <svg> element with viewBox="0 0 400 300" and xmlns="http://www.w3.org/2000/svg"; fill the whole canvas with a background; depict the core idea symbolically; no <text>, no <image>, no external references, no scripts. Keep it under 6000 characters.`;
  const out = await callModel({ role: 'model_3', system: MODEL_3_SYSTEM, prompt, schema });
  return sanitizeSvg(out.svg);
}

// P8 [model_1 generate]~: r14 + r18 → r19
export async function generateCopy(concept: Concept, format: CopyFormat): Promise<string> {
  const limit = COPY_LIMITS[format];
  const schema = z.object({ text: z.string().min(1).max(limit) });
  const prompt = `Concept:\n${JSON.stringify(concept, null, 2)}\n\nWrite ${format.replace('-', ' ')} copy for this concept, in its tone, for its audience. Maximum ${limit} characters. No hashtags unless the format is social-post. Return only the copy text.`;
  const out = await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt, schema });
  return out.text.trim();
}
