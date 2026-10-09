# Implementation notes

The design gave five process expressions and nothing else: no goal, no descriptions, no representation
descriptions, no references, no images. Everything below was decided by me.

## Interpretation
- **Domain**: from the identifiers (nightmare_text, dream_scene, associations, waking_triggers, positive_suggestions,
  reprocessed_ending, meditation_text, review_emotions, picture_book) I read the system as a nightmare-rescripting tool.
- **Who the humans are**: `human_2` = *Dreamer* (does every `select`: elements, emotions, changes, image, post-session
  emotions); `human_1` = *Guide*, e.g. a therapist or caregiver (specifies associations, waking triggers, the reprocess
  instruction and image feedback, reviews the script, records it). Both use the same screen; every step has a coloured
  actor badge (Dreamer / Guide / AI · writer / AI · illustrator / Tool). No accounts or separate views.
- **model_2 = SVG illustrator**: no image API was available, so model_2 is Claude via the CLI with its own system
  prompt, returning one SVG per call. Swap point: `generateImage()` in `server/steps.ts`.
- **`[model_1 modify]` nightmare_text → dream_scene**: a calm, second-person, present-tense retelling that keeps every
  element and the order of events, without adding events. The original is kept and shown next to it.
- **`[model_1 extract]` is not generative**: I enforce this with a grounding filter, so only phrases whose words occur in the scene are kept.
- **Process 2 first step drops selected_elements, associations and waking_triggers from the next state**: I read this as
  "consumed by the suggestion step". They are only sent to that prompt. Selected changes are likewise only sent to the ending prompt.
- **positive_suggestions** are `{element, change}` pairs; each `element` must be one of the selected elements (zod refine, otherwise retry).
- **reprocessed_ending** is a full rewritten dream that leads to a new ending (150–250 words), not just the last paragraph.
- **image_prompt (expand)**: 60–120 words, the most reassuring moment of the new ending, no text in the image.
- **dream_images***: 3 candidates per round, with fixed style variations (wide/watercolour, close/warm, storybook/night sky).
- **Process 3 loop**: a "Refine images again" control is shown when the guide has typed feedback. Each round appends a new
  prompt version (`imagePrompts[]`), new images tagged with `round`, and the feedback (`imageFeedback[]`). Earlier rounds stay
  visible in an "Earlier rounds" section, and the dreamer may choose an image from any round in process 4. The loop stops whenever the users move on.
- **model_1 modify for the image prompt** sees the prompt, the feedback and how many images there were. It does not see the SVGs, to keep the prompt small.
- **meditation_text**: a 350–500 word guided-imagery script that is read aloud before sleep, with "(pause)" markers. The prompt
  includes the chosen image's prompt and its SVG source (truncated to 12k characters), so the model can "see" the chosen image.
- **text_review**: the guide chooses Approve or Not suitable and can add notes. The design has no revision step, so a "Not suitable" verdict
  only lets the guide regenerate the script. The notes are not fed back into the prompt, because that would be a step the design does not contain.
  Approval unlocks recording and process 5.
- **spoken_meditation (`[human_1 generate]` audio)**: the guide records with the browser's MediaRecorder or uploads an audio file. The audio
  is kept in memory only, not persisted.
- **review_emotions**: unlocked after a recording exists. The same 14-emotion set is used as for initial_emotions, and they are not compared,
  because initial_emotions is not in that state.
- **Process 5**: 4–6 pages of 1–3 sentences each. The page prompts keep one consistent character and palette. One SVG is drawn per page, all in
  parallel. A page whose image failed shows "illustration unavailable". **picture_book** is a standalone HTML document
  (deterministic `composePictureBook`), which you can open in a new tab or download. Its title is fixed as "My New Dream".
- **Invalidation**: regenerating or reselecting an upstream representation clears everything derived from it (`clearAfter` in
  `src/session.ts`). Human-written text (emotions, associations, triggers, instruction) is kept.
- **Unlocking**: stage 2 opens when process 1's final state is complete (associations and waking triggers must not be empty, and the hint suggests
  writing "none known"). Stage 3 opens once there are images, stage 4 once there is an ending and images, and stage 5 once the script is approved.

## Emotion set (categorical)
fear, panic, sadness, anger, shame, guilt, disgust, helplessness, loneliness, confusion, calm, safety, hope, relief.

## Model prompts
All of them are in `server/steps.ts` (one function per operation). There are two role system prompts in `server/llm.ts`: model_1 is a gentle writer that
adds no new frightening or graphic content and gives no medical advice; model_2 is an SVG illustrator with a 512×512 viewBox and is not allowed scripts,
foreignObject, text elements or external resources. Every call uses `--json-schema` built from a zod schema
(`z.toJSONSchema`, without `$schema`), validates `structured_output` with zod, and retries once on failure.

## Technical choices
- Vite + React 19 + TypeScript client. Express + TypeScript server run with tsx. zod 4 for schemas. Vitest for tests.
- Provider: `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`,
  with the prompt sent on stdin and `CLAUDECODE` removed from the environment. The timeouts are 4 min for text and 5 min for images. Optional `MODEL_1`/`MODEL_2` env vars set the model for each role.
- SVG safety: `sanitizeSvg` (server/svg.ts) removes script, foreignObject, text, on* handlers and non-fragment hrefs before the SVG
  is injected into the page.
- Persistence: a single session in `localStorage`, with a "Start over" button. There is no database.
- Loading states: the button turns into a spinner showing "Working…". After a first result, each generative step shows "Regenerate …". Errors appear inline.
- Layout: a dark sidebar (brand, stage navigation with lock and done state, actor legend, start over, disclaimer) and one
  scrolling main column with five numbered stages. Each transformation is a white card with its actor badge and operation name.
- Styling: a warm paper background with a night-blue sidebar, orange for the dreamer, teal for the guide and violet for the AI. Scripts and the book use Georgia.
- A disclaimer says the tool does not replace professional care.

## Verification
- `npm run typecheck`, `npm test` (3 tests: the SVG sanitizer and the book composer), and `npm run build` all pass.
- Each of the 11 model endpoints was called once against the real CLI in sequence, and all succeeded (times ranged from about 4 s for extract to about 40 s for three images).
- The production server serves the built client.
- The React UI was not clicked through in a browser, because no browser automation was available. The UI wiring was checked only by the type checker.

## Did the design remind me of a published system?
The structure matches **Imagery Rehearsal Therapy (IRT)** for nightmares very closely: write down the nightmare, identify distressing
elements and emotions, explore associations and daytime triggers, change the dream into a new, non-threatening version, and
rehearse the new version through imagery. IRT is a clinical method (Krakow and colleagues), not a software system. I am also aware
of HCI research on generative-AI support for nightmare rescripting or dream visualisation, but I cannot name one specific
published system with confidence, and none of my choices came from such a system.

Choices that came from my knowledge of IRT rather than from the design:
- Making `human_1` a guide/therapist and `human_2` the dreamer.
- Making meditation_text a guided-imagery script for rehearsal before sleep, with relaxation at the start and a return to the room at the end.
- The suggestion prompt's types of change: the threat shrinks or becomes friendly, a helper arrives, the dreamer gains an ability, the place becomes safe.
- The non-graphic, gentle writing constraint and the "does not replace professional care" disclaimer.
- Treating the emotion check-in after the recording as a post-session mood rating. I picked the emotion vocabulary myself.
