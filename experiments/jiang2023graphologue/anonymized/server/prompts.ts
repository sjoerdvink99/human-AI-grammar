// Tool compose steps that produce instruction-language prompts for the model (r3, r10, r12, r18, r23, r26, r29).
import { FOLLOW_UP_KINDS, MORE_KINDS, type FollowUpKind, type MoreKind } from "../src/shared/defaults";

export const SYSTEM =
  "You write clear, accurate explanatory text with inline entity and relation annotations. " +
  "You always reply with a single JSON object and nothing else.";

const FORMAT_RULES = `Annotation format (must be followed exactly):
- Entity: [surface text ($N<number>)]
- Relation: [relation phrase ($R<number>, $N<from>, $N<to>)]`;

/** r1 + r2 -> r3 */
export function composeGeneratePrompt(question: string, instructions: string): string {
  return `${instructions}

${FORMAT_RULES}

Question from the user:
"""${question}"""

Answer the question in 3 to 6 short paragraphs (2–4 sentences each), each focused on one aspect.
Entity ids are shared by all paragraphs: continue numbering from paragraph to paragraph and reuse the id of an entity that was already introduced.
Reply with JSON: {"paragraphs": ["<annotated paragraph 1>", "<annotated paragraph 2>", ...]}`;
}

/** r4 item + r9 item -> r10 item */
export function composeRepairPrompt(paragraph: string, errors: string[], knownEntities: string[]): string {
  return `The following annotated paragraph has annotation problems.

${FORMAT_RULES}

Entities defined elsewhere in the response (you may refer to these ids):
${knownEntities.length ? knownEntities.join("\n") : "(none)"}

Problems found by the validator:
${errors.map((e) => `- ${e}`).join("\n")}

Paragraph:
"""${paragraph}"""

Rewrite the paragraph so that every problem is fixed. Keep the wording and meaning as close as possible; keep existing ids.
Every relation must refer to entities that are marked in this paragraph or listed above.
Reply with JSON: {"paragraph": "<fixed annotated paragraph>"}`;
}

/** r4 item -> r12 item (second opinion, independent annotation numbering) */
export function composeSecondOpinionPrompt(question: string, paragraph: string): string {
  return `Here is one paragraph from an answer to the question "${question}".

"""${paragraph}"""

Independently write your own explanation of the same point in one paragraph (2–4 sentences). Do not copy its wording;
state what you believe is accurate, including corrections if the paragraph is wrong.

${FORMAT_RULES}
Number your own entities and relations starting from $N1 and $R1.
Reply with JSON: {"paragraph": "<annotated paragraph>"}`;
}

/** r5 item -> r18 item */
export function composeFormalizePrompt(plain: string): string {
  return `Translate the factual claims in this paragraph into logic facts, one per line.

"""${plain}"""

Syntax:
  predicate(subject, object).
  predicate(subject).
Use lowercase snake_case for predicates and constants (e.g. converts(photosynthesis, light_energy).). Use is_a(x, y) for category membership.
Use only claims actually stated in the paragraph. 3 to 12 facts.
Reply with JSON: {"code": "<facts separated by newlines>"}`;
}

/** r4* + r21 + r22 -> r23 */
export function composeFollowUpPrompt(
  question: string,
  response: string[],
  selection: string,
  kind: FollowUpKind,
  nextEntity: number,
  knownEntities: string[],
): string {
  return `The user asked: "${question}"

Current annotated answer:
${response.map((p, i) => `(${i + 1}) ${p}`).join("\n\n")}

The user selected ${selection} in the diagram and asked: "${FOLLOW_UP_KINDS[kind]}".

Write ONE new paragraph (2–4 sentences) that responds to this request.
${FORMAT_RULES}
Reuse existing entity ids for entities that already exist:
${knownEntities.join("\n")}
Number any new entities from $N${nextEntity} upward. Relation ids may start at $R1 (they will be renumbered).
Reply with JSON: {"paragraph": "<annotated paragraph>"}`;
}

/** r4 item (selected by r25) -> r26 */
export function composeExpandPrompt(question: string, paragraph: string, nextEntity: number): string {
  return `The user asked: "${question}". Here is one annotated paragraph of the answer:

"""${paragraph}"""

Expand this paragraph into 2 or 3 paragraphs with more detail, mechanisms and specifics. Keep the existing entity ids for the
entities already in it, and number new entities from $N${nextEntity} upward.
${FORMAT_RULES}
Reply with JSON: {"paragraphs": ["<annotated paragraph>", ...]}`;
}

/** r1 + r4* + r28 -> r29 */
export function composeMorePrompt(
  question: string,
  response: string[],
  kind: MoreKind,
  nextEntity: number,
  knownEntities: string[],
): string {
  return `The user asked: "${question}"

Current annotated answer:
${response.map((p, i) => `(${i + 1}) ${p}`).join("\n\n")}

Task: ${MORE_KINDS[kind]}. Write 1 or 2 new paragraphs to append to the answer; do not repeat what is already said. Do not number the paragraphs.
${FORMAT_RULES}
Reuse existing entity ids for entities that already exist:
${knownEntities.join("\n")}
Number any new entities from $N${nextEntity} upward.
Reply with JSON: {"paragraphs": ["<annotated paragraph>", ...]}`;
}
