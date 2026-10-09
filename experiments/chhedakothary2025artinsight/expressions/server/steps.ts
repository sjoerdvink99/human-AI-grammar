import { callModel } from './model.js';
import { extractJson, validateGenerate, validateModify } from './validate.js';
import type { GenerateOutput, ModifyOutput } from '../shared/types.js';

const SYSTEM = `You write descriptions of artworks for a gallery and for people who cannot see the work.
Ground every visual claim in what is visible in the image. Do not invent the artist's name, date, or provenance.
Reply with ONLY one JSON object and no other text.`;

async function withRetry<T>(run: (feedback: string) => Promise<string>, validate: (x: unknown) => T): Promise<T> {
  let feedback = '';
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await run(feedback);
    try {
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      feedback = `Your previous reply was invalid (${(e as Error).message}). Reply again with ONLY the JSON object in the required shape.`;
    }
  }
  throw new Error(`Model output failed validation: ${(lastErr as Error).message}`);
}

/**
 * Process 1: (artwork_photo_1 + artwork_prompt_1) -> [model generate]~
 *   -> title_1 + descriptive_description_1 + creative_description_1 + questions_1*
 */
export function generateDescriptions(input: { artwork_photo_path: string; artwork_prompt: string }): Promise<GenerateOutput> {
  const prompt = `The person describing this artwork gave this instruction:
"""
${input.artwork_prompt || '(no extra instruction)'}
"""

Write:
- "title": a short evocative title for the artwork (at most 8 words, no quotes).
- "descriptive_description": an objective visual description, 80-150 words: subject, composition, colors, medium if visible, and spatial layout, from the most important element to details. No interpretation.
- "creative_description": an interpretive, evocative description, 80-150 words: mood, possible meanings, and sensory metaphors that help someone imagine the work without seeing it.
- "questions": 3 to 5 open questions a viewer might ask about this artwork (things the image cannot answer by itself, such as intent, process, or context).

Follow the instruction above where it does not conflict with these rules.

JSON shape:
{"title": string, "descriptive_description": string, "creative_description": string, "questions": [string, ...]}`;
  return withRetry(
    (feedback) => callModel({ system: SYSTEM, prompt: feedback ? `${prompt}\n\n${feedback}` : prompt, imagePath: input.artwork_photo_path }),
    validateGenerate,
  );
}

/**
 * Process 4: (artwork_photo_1 + artwork_prompt_1 + descriptive_description_1 + creative_description_1
 *   + questions_1* + transcript_1 + use_recording_1) -> [model modify]~
 *   -> descriptive_description_2 + creative_description_2 + questions_2*
 */
export function reviseWithTranscript(input: {
  artwork_photo_path: string;
  artwork_prompt: string;
  descriptive_description: string;
  creative_description: string;
  questions: string[];
  transcript: string;
}): Promise<ModifyOutput> {
  const prompt = `The person describing this artwork gave this instruction:
"""
${input.artwork_prompt || '(no extra instruction)'}
"""

Current descriptive description:
"""
${input.descriptive_description}
"""

Current creative description:
"""
${input.creative_description}
"""

Current questions:
${input.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}

Transcript of an audio recording someone made about this artwork:
"""
${input.transcript}
"""

Revise the three items using the transcript:
- "descriptive_description": keep it objective and grounded in the image. Correct anything the transcript contradicts, and add factual details from it (for example materials or technique). Stay at 80-170 words.
- "creative_description": weave in the intent, story, or feeling from the transcript, and attribute it ("the artist says ..." when the speaker is clearly the artist, otherwise "the recording describes ..."). Stay at 80-170 words.
- "questions": remove questions the transcript answers and keep or add open questions, 3 to 5 in total.
Do not invent facts that are in neither the image nor the transcript.

JSON shape:
{"descriptive_description": string, "creative_description": string, "questions": [string, ...]}`;
  return withRetry(
    (feedback) => callModel({ system: SYSTEM, prompt: feedback ? `${prompt}\n\n${feedback}` : prompt, imagePath: input.artwork_photo_path }),
    validateModify,
  );
}
