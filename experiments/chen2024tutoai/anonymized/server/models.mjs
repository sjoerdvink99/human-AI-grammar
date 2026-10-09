// Model steps. One prompt per operation, built only from the representations in the preceding state.
import { callModel } from './llm.mjs';
import { EFFECTS } from '../shared/effects.mjs';
import { ENTITY_KINDS, validateEntities, validateEffectChoices, validateSegments, validateRegions } from '../shared/validate.mjs';

/** model_1 extract~ (process 1): r1 figure + r2 narration → r3 entities* */
export function extractEntities({ imagePath, narration }) {
  const prompt = `You are model_1, an analyst of figures (charts, diagrams, photos, illustrations).
The image is the figure. Below is the narration that explains it.

Extract the visual elements of the figure that a viewer might need to look at while hearing the
narration: data marks (bars, lines, points, slices), axes, labels, legend items, titles, regions and
depicted objects. Prefer elements the narration refers to, but include other salient ones.

For each element give:
- name: short name as it would be referred to in speech (e.g. "2019 bar", "y-axis", "Europe")
- kind: one of ${ENTITY_KINDS.join(', ')}
- description: one sentence on what it is / where it is
- value: the data value or text it shows, if any ("" otherwise)
- aliases: other words or phrases the narration (or a speaker) might use for it, especially exact phrases from the narration

Return {"entities":[{"name":...,"kind":...,"description":...,"value":...,"aliases":[...]}]} with at most 25 entities.

NARRATION:
"""${narration}"""`;
  return callModel({ prompt, images: [imagePath], validate: validateEntities });
}

/** model_2 select (process 1): r1 + r2 + r3 → r4 suggested emphasis effects* */
export function selectEffects({ imagePath, narration, entities }) {
  const prompt = `You are model_2, an animation director. The image is a figure that will be presented
with a spoken narration. For each element of the figure, select ONE emphasis effect from this fixed library
to use when the narration mentions it:
${EFFECTS.map((e) => `- ${e.id}: ${e.hint}`).join('\n')}

Choose effects that suit the element (e.g. spotlight for a small key point, underline for text labels,
tint for areas, highlight for marks) and vary them so the presentation does not feel monotonous.

ELEMENTS:
${JSON.stringify(entities.map(({ id, name, kind, description }) => ({ id, name, kind, description })))}

NARRATION:
"""${narration}"""

Return {"choices":[{"entityId":"e1","effect":"<one library id>","reason":"<short reason>"}]} with one entry per element.`;
  return callModel({ prompt, images: [imagePath], validate: (v) => validateEffectChoices(v, entities) });
}

/** model_1 extract~ (process 2): r1 + r2 → r5 narration segments* */
export function extractSegments({ imagePath, narration }) {
  const prompt = `You are model_1, preparing a narration to be spoken over the figure in the image.
Split the narration into short, speakable segments. Each segment should refer to one thing to look at
in the figure (one scene of an animation), typically a clause or a sentence of 4–25 words.
Keep the original wording and order; only trim filler or fix punctuation for speech. Cover the whole narration.

NARRATION:
"""${narration}"""

Return {"segments":[{"text":"..."}]}.`;
  return callModel({ prompt, images: [imagePath], validate: (v) => validateSegments(v, narration) });
}

/** model_3 extract (process 2): r1 + r2 + r5 → r7 regions* (r6 crops are cut from these boxes) */
export function groundSegments({ imagePath, narration, segments, width, height }) {
  const prompt = `You are model_3, a visual grounding model. The image is ${width}×${height} pixels
(x to the right, y downward, origin top-left). For each narration segment, locate the region of the image
that the segment talks about — the area a viewer should look at while hearing it. If a segment refers to
the figure as a whole or nothing specific, use a box covering the relevant main area. Be as precise as you can.

SEGMENTS:
${JSON.stringify(segments)}

FULL NARRATION (context):
"""${narration}"""

Return {"regions":[{"segmentId":"s1","box":{"x":<left px>,"y":<top px>,"w":<width px>,"h":<height px>}}]} with one entry per segment.`;
  return callModel({ prompt, images: [imagePath], validate: (v) => validateRegions(v, segments, width, height) });
}
