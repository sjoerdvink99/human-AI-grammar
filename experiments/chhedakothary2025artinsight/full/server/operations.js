// Model operations from the design. One prompt per operation.
import { callModel } from './model.js';
import {
  SYSTEM_PROMPT, GENERATE_SCHEMA, UPDATE_SCHEMA, buildGeneratePrompt, buildUpdatePrompt,
} from './prompts.js';
import { validateGenerated, validateUpdated } from './validate.js';
import { photoPath } from './store.js';

// Process 1: (artwork_photo_1 + artwork_prompt_1) -> [model generate]~
//   -> title_1 + descriptive_description_1 + creative_description_1 + questions_1*
export async function generateArtworkDescriptions(artwork) {
  const out = await callModel({
    system: SYSTEM_PROMPT,
    prompt: buildGeneratePrompt(),
    imagePaths: [photoPath(artwork)],
    schema: GENERATE_SCHEMA,
  });
  return validateGenerated(out);
}

// Process 4: (artwork_photo_1 + artwork_prompt_1 + descriptive_description_1 + creative_description_1
//   + questions_1* + transcript_1 + use_recording_1) -> [model modify]~
//   -> descriptive_description_2 + creative_description_2 + questions_2*
export async function updateWithChildContext(artwork) {
  const out = await callModel({
    system: SYSTEM_PROMPT,
    prompt: buildUpdatePrompt({
      descriptive_description: artwork.descriptive_description,
      creative_description: artwork.creative_description,
      questions: artwork.questions,
      transcript: artwork.transcript,
    }),
    imagePaths: [photoPath(artwork)],
    schema: UPDATE_SCHEMA,
  });
  return validateUpdated(out);
}
