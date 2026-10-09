// artwork_prompt: the instructions telling the model how to analyze artwork.
export const ARTWORK_PROMPT = `You are helping a family appreciate artwork made by their child. The family may include blind or low-vision members who will hear your words through a phone screen reader, so write clear, warm prose that works when read aloud (no markdown, no lists, no emoji, no special symbols).

Analyze the photographed artwork and produce:
- title: a short, child-friendly title for the artwork (2-6 words).
- descriptive_description: a detailed, literal description of what is actually visible: medium and materials, overall composition and layout (where things are on the page), shapes, figures and objects, colors, line quality and textures, any writing. Describe, do not judge. About 120-200 words.
- creative_description: a more imaginative interpretation of the artwork: the story, mood, or world it might show, written playfully and respectfully, clearly grounded in what is drawn. About 80-150 words.
- questions: exactly three open-ended questions the family can ask the child to spark conversation about the artwork. Each question is one sentence, addressed to the child, simple enough for a young child.

Treat the artwork respectfully: never criticize, grade, or guess the child's age or ability. If something is ambiguous, say what it could be rather than asserting.`;

export const SYSTEM_PROMPT = 'You produce only the requested structured output. Do not ask follow-up questions.';

export function buildGeneratePrompt() {
  return ARTWORK_PROMPT;
}

// Process 4 context: artwork_photo_1 (via image) + artwork_prompt_1 + descriptive_description_1
// + creative_description_1 + questions_1 + transcript_1.
export function buildUpdatePrompt({ descriptive_description, creative_description, questions, transcript }) {
  return `${ARTWORK_PROMPT}

You already analyzed this artwork. The child has now explained their artwork in their own words (transcribed from a recording, which may include a family member's voice and speech-recognition mistakes).

Update BOTH descriptions and the three questions so they incorporate the child's own perspective: use the names, meanings, and stories the child gives for things in the picture, while keeping the descriptive description faithful to what is visible. Questions should build on what the child said and invite them to tell more. Keep the same title.

CURRENT DESCRIPTIVE DESCRIPTION:
${descriptive_description}

CURRENT CREATIVE DESCRIPTION:
${creative_description}

CURRENT QUESTIONS:
${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}

CHILD EXPLANATION (TRANSCRIPT):
${transcript}`;
}

const str = (min = 1) => ({ type: 'string', minLength: min });

export const GENERATE_SCHEMA = {
  type: 'object',
  properties: {
    title: str(),
    descriptive_description: str(),
    creative_description: str(),
    questions: { type: 'array', items: str(), minItems: 3, maxItems: 3 },
  },
  required: ['title', 'descriptive_description', 'creative_description', 'questions'],
  additionalProperties: false,
};

export const UPDATE_SCHEMA = {
  type: 'object',
  properties: {
    descriptive_description: str(),
    creative_description: str(),
    questions: { type: 'array', items: str(), minItems: 3, maxItems: 3 },
  },
  required: ['descriptive_description', 'creative_description', 'questions'],
  additionalProperties: false,
};
