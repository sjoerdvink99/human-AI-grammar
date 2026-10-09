// tool_1 compose steps: building prompts only from the representations in the preceding state.
import { isOFBS, type IdeaMap, type OFBS } from '../shared/types.ts';

const OFBS_SPEC = `Each idea uses the object-function-behavior-structure format:
- "object": the artifact or concept itself, named and described in one sentence
- "function": the purpose it serves for the user (what it is for)
- "behavior": how it acts or operates to achieve that function
- "structure": its physical or logical parts, materials, and how they are arranged
Keep each field to one or two concise sentences.`;

const ideaJson = (i: OFBS) =>
  JSON.stringify({ object: i.object, function: i.function, behavior: i.behavior, structure: i.structure });

/** Process 1: design_task -> initialization_prompt */
export function composeInitializationPrompt(designTask: string): string {
  return `You are helping a designer with conceptual design.

Design task: ${designTask}

Generate exactly four distinct design ideas for this task. Make them clearly different from each other in their working principle, not variations of one concept.

${OFBS_SPEC}

Reply with JSON only: an array of exactly four objects with string keys "object", "function", "behavior", "structure".`;
}

/** Process 2: design_task + new_creation_request (+ idea_map, to avoid duplicates) -> new_creation_prompt */
export function composeNewCreationPrompt(designTask: string, map: IdeaMap): string {
  const existing = map.ideas.map((i) => `- ${i.object}`).join('\n') || '(none)';
  return `You are helping a designer with conceptual design.

Design task: ${designTask}

Ideas already in the design space (objects only):
${existing}

Generate ONE new, independent design idea for the task that is different from all ideas above.

${OFBS_SPEC}

Reply with JSON only: one object with string keys "object", "function", "behavior", "structure".`;
}

export function describeDistance(d: number): string {
  if (d < 0.2) return 'very near: stay in the same domain and working principle, change one aspect of the source idea';
  if (d < 0.4) return 'near: same domain, but a noticeably different mechanism or form';
  if (d < 0.6) return 'moderate: borrow from a neighbouring domain while keeping the core function';
  if (d < 0.8) return 'far: transfer the core function from a clearly different domain (e.g. nature, another industry)';
  return 'very far: a distant analogy from an unrelated domain that only shares the abstract function';
}

/** Process 4: design_task + ai_source + target_distance -> analogy_prompt */
export function composeAnalogyPrompt(designTask: string, source: OFBS, targetDistance: number): string {
  return `You are helping a designer explore a conceptual design space through analogical reasoning.

Design task: ${designTask}

Source idea:
${ideaJson(source)}

Generate ONE new idea related to the source idea by analogy, at an analogical distance of ${targetDistance.toFixed(2)} on a scale from 0 (nearly identical) to 1 (very distant analogy).
At this distance the new idea should be ${describeDistance(targetDistance)}.
The new idea must still address the design task.

${OFBS_SPEC}

Reply with JSON only: one object with string keys "object", "function", "behavior", "structure".`;
}

/** Validation applied to generated ideas (initial_ideas, standalone_ai_idea, derived_ai_idea). */
export function validateIdea(v: unknown): OFBS {
  if (!isOFBS(v)) throw new Error('idea must have non-empty object, function, behavior, structure');
  return { object: v.object.trim(), function: v.function.trim(), behavior: v.behavior.trim(), structure: v.structure.trim() };
}

export function validateInitialIdeas(v: unknown): OFBS[] {
  if (!Array.isArray(v) || v.length !== 4) throw new Error('expected exactly four ideas');
  return v.map(validateIdea);
}
