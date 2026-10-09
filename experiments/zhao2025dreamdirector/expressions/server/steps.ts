/**
 * One function per model transformation in design.json. Each builds its prompt only from the
 * representations present in the state before that transformation, and validates its output.
 */
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { callModel } from './llm.js';
import { sanitizeSvg } from './svg.js';
import { EMOTIONS, type DreamImage, type Suggestion } from '../src/types.js';

const emotion = z.enum(EMOTIONS);
const text = z.string().trim().min(1);

const block = (label: string, value: string | string[]) =>
  `<${label}>\n${Array.isArray(value) ? value.map((v) => `- ${v}`).join('\n') : value}\n</${label}>`;

// ---------------------------------------------------------------- process 1

/** [model_1 modify]~ nightmare_text_1 -> dream_scene_1 */
export const ModifyNightmareIn = z.object({ nightmareText: text.max(8000) });
export async function modifyNightmareToScene(i: z.infer<typeof ModifyNightmareIn>) {
  const out = await callModel({
    role: 'model_1',
    schema: z.object({ dreamScene: text }),
    prompt: [
      'Rewrite the dreamer\'s account of a nightmare as one coherent dream scene, in second person ("you"), present tense, 120-220 words.',
      'Keep every person, place, object and event the dreamer mentions, in their order, but describe distressing details in calm, non-graphic language.',
      'Do not add new events and do not change the ending yet.',
      block('nightmare_text', i.nightmareText),
    ].join('\n\n'),
  });
  return out;
}

/** [model_1 extract] dream_scene_1 -> dream_elements_1* (non-generative: phrases must come from the scene) */
export const ExtractElementsIn = z.object({ dreamScene: text });
export async function extractDreamElements(i: z.infer<typeof ExtractElementsIn>) {
  const out = await callModel({
    role: 'model_1',
    schema: z.object({ dreamElements: z.array(text.max(80)).min(2).max(14) }),
    prompt: [
      'Extract the key elements of this dream scene: the people or figures, places, objects, actions and sensations.',
      'Return 5-12 short phrases (1-5 words each), copied as exactly as possible from the scene text, in order of appearance, without duplicates.',
      block('dream_scene', i.dreamScene),
    ].join('\n\n'),
  });
  // Grounding check: keep elements whose content words occur in the scene.
  const scene = i.dreamScene.toLowerCase();
  const grounded = unique(out.dreamElements).filter((el) =>
    el
      .toLowerCase()
      .split(/[^a-z0-9'À-ɏ]+/i)
      .filter((w) => w.length > 3)
      .some((w) => scene.includes(w)),
  );
  return { dreamElements: grounded.length >= 2 ? grounded : unique(out.dreamElements) };
}

// ---------------------------------------------------------------- process 2

/** [model_1 generate]~ dream_scene + selected_elements + initial_emotions + associations + waking_triggers -> positive_suggestions_1* */
export const SuggestIn = z.object({
  dreamScene: text,
  selectedElements: z.array(text).min(1),
  initialEmotions: z.array(emotion).min(1),
  associations: z.string(),
  wakingTriggers: z.string(),
});
export async function generatePositiveSuggestions(i: z.infer<typeof SuggestIn>): Promise<{ positiveSuggestions: Suggestion[] }> {
  const allowed = new Set(i.selectedElements);
  const out = await callModel({
    role: 'model_1',
    schema: z.object({
      suggestions: z
        .array(z.object({ element: text, change: text.max(300) }))
        .min(2)
        .max(10)
        .refine((xs) => xs.every((x) => allowed.has(x.element)), 'element must be one of the selected elements'),
    }),
    prompt: [
      'Propose positive changes to this nightmare that the dreamer could rehearse.',
      'For each selected element give 1-2 alternative changes. Each change should transform the element so the dreamer feels more safe, capable or connected — for example the threat shrinks or becomes friendly, a helper arrives, the dreamer gains an ability, the place becomes protected.',
      'Use the associations and waking triggers to make the changes personally meaningful and to counter the listed emotions. One sentence per change, addressed to the dreamer ("you").',
      'The "element" field must be copied exactly from the selected elements list.',
      block('dream_scene', i.dreamScene),
      block('selected_elements', i.selectedElements),
      block('initial_emotions', i.initialEmotions),
      block('associations', i.associations || '(none given)'),
      block('waking_triggers', i.wakingTriggers || '(none given)'),
    ].join('\n\n'),
  });
  return { positiveSuggestions: out.suggestions.map((s) => ({ id: randomUUID(), ...s })) };
}

/** [model_1 generate]~ dream_scene + initial_emotions + selected_changes + reprocess_instruction -> reprocessed_ending_1 */
export const EndingIn = z.object({
  dreamScene: text,
  initialEmotions: z.array(emotion),
  selectedChanges: z.array(z.object({ element: text, change: text })).min(1),
  reprocessInstruction: text,
});
export async function generateReprocessedEnding(i: z.infer<typeof EndingIn>) {
  return callModel({
    role: 'model_1',
    schema: z.object({ reprocessedEnding: text }),
    prompt: [
      'Write a new version of this dream in which the chosen changes happen, leading to a new, safe and empowering ending.',
      'Second person, present tense, 150-250 words. Start from a recognisable moment of the original scene, then let the changes unfold. Follow the guide\'s instruction. End in a state that is the opposite of the initial emotions.',
      block('dream_scene', i.dreamScene),
      block('initial_emotions', i.initialEmotions),
      block('selected_changes', i.selectedChanges.map((c) => `${c.element}: ${c.change}`)),
      block('reprocess_instruction', i.reprocessInstruction),
    ].join('\n\n'),
  });
}

/** [model_1 expand]~ … + reprocessed_ending -> image_prompt_1 */
export const ImagePromptIn = z.object({
  dreamScene: text,
  initialEmotions: z.array(emotion),
  reprocessInstruction: text,
  reprocessedEnding: text,
});
export async function expandImagePrompt(i: z.infer<typeof ImagePromptIn>) {
  return callModel({
    role: 'model_1',
    schema: z.object({ imagePrompt: text.max(900) }),
    prompt: [
      'Write an illustration prompt (60-120 words) depicting the most reassuring moment of the new dream ending.',
      'Describe subject, setting, composition, light and colour palette. The mood must be calm and safe — nothing from the original threat should look frightening. No text or lettering in the image.',
      block('dream_scene', i.dreamScene),
      block('initial_emotions', i.initialEmotions),
      block('reprocess_instruction', i.reprocessInstruction),
      block('reprocessed_ending', i.reprocessedEnding),
    ].join('\n\n'),
  });
}

/** [model_2 generate]~ — one illustration. The image provider swap point. */
export async function generateImage(prompt: string, variation?: string): Promise<string> {
  const out = await callModel({
    role: 'model_2',
    timeoutMs: 300_000,
    schema: z.object({ svg: text }).refine((o) => sanitizeSvg(o.svg) !== null, 'svg must contain an <svg> element'),
    prompt: [
      'Draw this illustration as a single SVG.',
      block('image_prompt', prompt),
      variation ? block('variation', variation) : '',
    ].join('\n\n'),
  });
  return sanitizeSvg(out.svg)!;
}

const VARIATIONS = [
  'Wide view, soft watercolour-like gradients.',
  'Close view on the main figure, warm light.',
  'Storybook style with simple rounded shapes and a night-sky palette.',
];

/** [model_2 generate]~ image_prompt -> dream_images_1* (3 candidates) */
export const DreamImagesIn = z.object({ imagePrompt: text, round: z.number().int().min(1) });
export async function generateDreamImages(i: z.infer<typeof DreamImagesIn>): Promise<{ dreamImages: DreamImage[] }> {
  const results = await Promise.allSettled(VARIATIONS.map((v) => generateImage(i.imagePrompt, v)));
  const dreamImages = results
    .filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled')
    .map((r) => ({ id: randomUUID(), svg: r.value, prompt: i.imagePrompt, round: i.round }));
  if (!dreamImages.length) throw (results[0] as PromiseRejectedResult).reason;
  return { dreamImages };
}

// ---------------------------------------------------------------- process 3

/** [model_1 modify]~ image_prompt_1 + dream_images_1* + image_feedback_1 -> image_prompt_2 */
export const ModifyPromptIn = z.object({ imagePrompt: text, imageFeedback: text, imageCount: z.number().int() });
export async function modifyImagePrompt(i: z.infer<typeof ModifyPromptIn>) {
  return callModel({
    role: 'model_1',
    schema: z.object({ imagePrompt: text.max(900) }),
    prompt: [
      `The guide reviewed ${i.imageCount} illustrations made from this prompt and gave feedback.`,
      'Revise the illustration prompt so the next images follow the feedback. Keep what the feedback does not mention. Keep the mood calm and safe, no text in the image. 60-120 words.',
      block('image_prompt', i.imagePrompt),
      block('image_feedback', i.imageFeedback),
    ].join('\n\n'),
  });
}

// ---------------------------------------------------------------- process 4

/** [model_1 generate]~ chosen_dream_image + dream_scene + initial_emotions + reprocess_instruction + reprocessed_ending -> meditation_text_1 */
export const MeditationIn = z.object({
  chosenImagePrompt: text,
  chosenImageSvg: z.string().max(40000),
  dreamScene: text,
  initialEmotions: z.array(emotion),
  reprocessInstruction: text,
  reprocessedEnding: text,
});
export async function generateMeditation(i: z.infer<typeof MeditationIn>) {
  return callModel({
    role: 'model_1',
    schema: z.object({ meditationText: text }),
    prompt: [
      'Write a guided imagery meditation script (350-500 words) that the guide will read aloud to the dreamer, to rehearse the new version of the dream before sleep.',
      'Structure: settle the body and breath; briefly and gently enter the beginning of the dream scene; let the new ending unfold slowly, using the visual details of the chosen illustration; stay with the feelings of safety; return gently to the room.',
      'Second person, present tense, short sentences, with "(pause)" markers where the reader should pause. Do not dwell on frightening details.',
      block('chosen_dream_image_prompt', i.chosenImagePrompt),
      block('chosen_dream_image_svg', i.chosenImageSvg.slice(0, 12000)),
      block('dream_scene', i.dreamScene),
      block('initial_emotions', i.initialEmotions),
      block('reprocess_instruction', i.reprocessInstruction),
      block('reprocessed_ending', i.reprocessedEnding),
    ].join('\n\n'),
  });
}

// ---------------------------------------------------------------- process 5

/** [model_1 decompose]~ meditation_text_1 -> scene_segments_1* */
export const DecomposeIn = z.object({ meditationText: text });
export async function decomposeMeditation(i: z.infer<typeof DecomposeIn>) {
  const out = await callModel({
    role: 'model_1',
    schema: z.object({ sceneSegments: z.array(text.max(500)).min(3).max(8) }),
    prompt: [
      'Turn this meditation into the pages of a short picture book. Split it into 4-6 consecutive scenes, one per page.',
      'For each page write 1-3 simple sentences of page text drawn from the meditation (drop "(pause)" markers and breathing instructions that have no visual content). Keep the order of the meditation.',
      block('meditation_text', i.meditationText),
    ].join('\n\n'),
  });
  return { sceneSegments: out.sceneSegments };
}

/** [model_1 expand]~ scene_segments_1* -> book_image_prompts_1* */
export const BookPromptsIn = z.object({ sceneSegments: z.array(text).min(1) });
export async function expandBookPrompts(i: z.infer<typeof BookPromptsIn>) {
  const n = i.sceneSegments.length;
  const out = await callModel({
    role: 'model_1',
    schema: z.object({ bookImagePrompts: z.array(text.max(700)).length(n) }),
    prompt: [
      `Write one illustration prompt per page (${n} prompts, same order). Each 40-80 words: subject, setting, composition, palette.`,
      'Keep a consistent main character, palette and storybook style across all pages. Calm and safe mood, no text in the images.',
      block('scene_segments', i.sceneSegments.map((s, k) => `page ${k + 1}: ${s}`)),
    ].join('\n\n'),
  });
  return out;
}

/** [model_2 generate]~ book_image_prompts_1* -> book_images_1* */
export const BookImagesIn = z.object({ bookImagePrompts: z.array(text).min(1) });
export async function generateBookImages(i: z.infer<typeof BookImagesIn>) {
  const results = await Promise.allSettled(i.bookImagePrompts.map((p) => generateImage(p, 'Storybook page illustration.')));
  return { bookImages: results.map((r) => (r.status === 'fulfilled' ? r.value : null)) };
}

function unique(xs: string[]) {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = x.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
