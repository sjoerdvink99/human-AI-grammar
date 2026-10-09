# Plan — "System X" (nightmare rescripting studio)

The design has no goal, description, representation descriptions, references or images. From the identifiers
(nightmare_text, dream_scene, associations, waking_triggers, reprocessed_ending, meditation_text, picture_book)
I read it as a **guided nightmare-rescripting tool** (in the spirit of imagery rehearsal): a dreamer and a guide
work together on one screen to turn a nightmare into a new, safer ending, an illustration, a guided meditation
recorded by the guide, and finally a picture book.

Actor interpretation (default taken, not confirmed by the design):

- `human_2` = **Dreamer** (the person who had the nightmare): makes all `select` steps (elements, emotions, changes, image, post-session emotions).
- `human_1` = **Guide** (therapist / caregiver): specifies associations, waking triggers, reprocess instruction, image feedback; reviews the meditation text; records it aloud.
- `model_1` = text model (Claude via CLI, text-oriented system prompts).
- `model_2` = illustration model. No image API is available, so model_2 is Claude via CLI with a separate system prompt that returns a **self-contained SVG illustration**. Swappable behind `generateImage()`.

## Stack

- Vite + React + TypeScript client (`src/`), Express + TypeScript server (`server/`, run with `tsx`).
- All model calls go through one function `callModel()` in `server/llm.ts` which spawns `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment, `--tools ""`, a per-role system prompt, and `--json-schema` for structured output; outputs validated with zod.
- State: one session object in React, persisted to `localStorage` (audio kept in memory as a Blob URL only).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| nightmare_text | `string` | the dreamer's own account of the nightmare | src/types.ts |
| dream_scene | `string` | model_1 rewrite of the nightmare as a coherent present-tense scene (keeps content, softens graphic detail) | src/types.ts |
| dream_elements | `string[]` | short noun phrases: people, places, objects, actions in the scene | src/types.ts |
| selected_elements | `string[]` ⊂ dream_elements | the elements the dreamer finds most distressing | src/types.ts |
| initial_emotions | `Emotion[]` | from fixed EMOTIONS set | src/types.ts |
| associations | `string` | guide's notes on what the elements are associated with in waking life | src/types.ts |
| waking_triggers | `string` | guide's notes on daytime situations that trigger the nightmare | src/types.ts |
| positive_suggestions | `Suggestion[]` (`{id,element,change}`) | model_1 proposals for changing the dream | src/types.ts |
| selected_changes | `Suggestion[]` ⊂ suggestions | chosen by dreamer | src/types.ts |
| reprocess_instruction | `string` | guide's instruction for how the new ending should go | src/types.ts |
| reprocessed_ending | `string` | new ending of the dream, model_1 | src/types.ts |
| image_prompt | `ImagePrompt` versions `string[]` | illustration prompt; later versions after feedback | src/types.ts |
| dream_images | `DreamImage[]` (`{id,svg,prompt,round}`) | 3 SVG illustrations per round; earlier rounds kept | src/types.ts |
| image_feedback | `string` | guide's feedback on the current images | src/types.ts |
| chosen_dream_image | `DreamImage` | dreamer's pick | src/types.ts |
| meditation_text | `string` | guided imagery script rehearsing the new dream | src/types.ts |
| text_review | `{approved:boolean, notes:string}` | guide's review | src/types.ts |
| spoken_meditation | `Blob` (audio/webm) | guide's recording | src/types.ts |
| review_emotions | `Emotion[]` | dreamer's emotions after listening | src/types.ts |
| scene_segments | `string[]` | meditation split into 4–6 book pages | src/types.ts |
| book_image_prompts | `string[]` | one per segment | src/types.ts |
| book_images | `string[]` (SVG) | one per segment | src/types.ts |
| picture_book | `string` (standalone HTML) | composed book, viewable and downloadable | src/types.ts |

## Transformations

| process | step | code | file |
| --- | --- | --- | --- |
| 1 | [model_1 modify]~ nightmare_text → dream_scene | `modifyNightmareToScene` / POST /api/dream-scene | server/steps.ts |
| 1 | [model_1 extract] → dream_elements | `extractDreamElements` / POST /api/dream-elements | server/steps.ts |
| 1 | [human_2 select] elements | `ElementPicker` chips | src/steps/Process1.tsx |
| 1 | [human_2 select] initial emotions | `EmotionPicker` | src/steps/Process1.tsx |
| 1 | [human_1 specify] associations | textarea | src/steps/Process1.tsx |
| 1 | [human_1 specify] waking triggers | textarea | src/steps/Process1.tsx |
| 2 | [model_1 generate]~ positive_suggestions | `generatePositiveSuggestions` | server/steps.ts |
| 2 | [human_2 select] selected_changes | checkable cards | src/steps/Process2.tsx |
| 2 | [human_1 specify] reprocess_instruction | textarea | src/steps/Process2.tsx |
| 2 | [model_1 generate]~ reprocessed_ending | `generateReprocessedEnding` | server/steps.ts |
| 2 | [model_1 expand]~ image_prompt | `expandImagePrompt` | server/steps.ts |
| 2 | [model_2 generate]~ dream_images | `generateDreamImages` → `generateImage` | server/steps.ts, server/llm.ts |
| 3 | [human_1 specify] image_feedback | feedback field under gallery | src/steps/Process3.tsx |
| 3 | [model_1 modify]~ image_prompt_2 | `modifyImagePrompt` | server/steps.ts |
| 3 | [model_2 generate]~ dream_images (loop) | `generateDreamImages`; rounds kept | server/steps.ts |
| 4 | [human_2 select] chosen_dream_image | gallery click | src/steps/Process4.tsx |
| 4 | [model_1 generate]~ meditation_text | `generateMeditation` | server/steps.ts |
| 4 | [human_1 evaluate] text_review | approve + notes | src/steps/Process4.tsx |
| 4 | [human_1 generate] spoken_meditation | MediaRecorder recorder | src/steps/Process4.tsx |
| 4 | [human_2 select] review_emotions | `EmotionPicker` | src/steps/Process4.tsx |
| 5 | [model_1 decompose]~ scene_segments | `decomposeMeditation` | server/steps.ts |
| 5 | [model_1 expand]~ book_image_prompts | `expandBookPrompts` | server/steps.ts |
| 5 | [model_2 generate]~ book_images | `generateBookImages` | server/steps.ts |
| 5 | [tool compose] picture_book | `composePictureBook` (deterministic HTML) | src/compose.ts |

## Images
None in the design.

## Open choices and defaults taken
- Provider: Claude Code CLI; images as SVG from Claude (model_2).
- Persistence: localStorage, single session, "Start over" button.
- Layout: one page, five numbered stages stacked vertically in a left-hand stepper; each step labelled with its actor (Dreamer / Guide / AI).
- Emotion set: fixed list of 14 emotions.
- Image count: 3 per round; book pages: 4–6.
