# Plan — System X (nightmare therapy companion)

Design: `design.json` (5 processes, no references, no images).
Actors: `human_1` = therapist, `human_2` = client, `model_1` = language model,
`model_2` = text-to-image model, `tool` = application code.

## Stack (empty repo → minimal stack, default taken)

- Backend: Node 20, zero-dependency `http` server (`server/`).
- Frontend: single-page vanilla JS + CSS (`public/`), tablet-style layout standing in for the iOS app.
- Persistence: one JSON file per therapy session in `data/sessions/`, images/audio/books as files in `data/`.
- Models: every model step goes through one function `callModel()` in `server/provider.js`, which runs
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env.
  `model_1` and `model_2` are separate configurations (`MODEL_1`, `MODEL_2` env vars).
- `model_2` (text-to-image): no image API is available, so the stand-in asks Claude to render the prompt as a
  self-contained SVG illustration (+ a short caption). It sits behind `generateImage()` so a real
  text-to-image provider can be swapped in.
- Tests: `node --test` on validation, composition and the provider's parsing.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| nightmare_text | string | client's account, typed by therapist | server/store.js (session) |
| dream_scene | string | condensed storyline | 〃 |
| dream_elements | `{id,kind,text}[]` (kind ∈ person/place/object/event/feeling) | extracted elements | 〃 |
| selected_elements | `string[]` (element ids) | client's important elements | 〃 |
| initial_emotions | `Emotion[]` from fixed set | client's emotions about the nightmare | server/emotions.js |
| associations | string | therapist notes | session |
| waking_triggers | string | therapist notes | session |
| positive_suggestions | `{id,kind:'word'|'alternative',text,replaces?}[]` | model_1 ideas | session |
| selected_changes | `string[]` (suggestion ids) | client's chosen changes | session |
| reprocess_instruction | string | therapist's description of changes | session |
| reprocessed_ending | string | positive ending | session |
| image_prompt | `{version,text,feedback?}[]` (all versions kept) | image prompts | session |
| dream_images | `rounds[{round,promptVersion,feedback,images[4]{file,caption,status}}]` | candidates | session + data/images |
| image_feedback | string per round | therapist feedback | session |
| chosen_dream_image | `{round,index}` | client's preferred image | session |
| meditation_text | string | meditation script | session |
| text_review | `{approved:boolean,comment}` | therapist's positivity check | session |
| spoken_meditation | `{file,mime}` | audio recorded while therapist reads aloud | data/audio |
| review_emotions | `Emotion[]` | emotions after meditation | session |
| scene_segments | `{title,text}[]` (4–7) | narrative scenes | session |
| book_image_prompts | `string[]` (one per scene) | illustration prompts | session |
| book_images | `{file,caption,status}[]` | illustrations | session + data/images |
| picture_book | `{file,createdAt}` | standalone HTML storybook | data/books |

## Transformations

| process | actor op | function / component |
| --- | --- | --- |
| 1 | model_1 modify (condense) | `condenseNightmare` server/operations.js; UI step "Nightmare" |
| 1 | model_1 extract | `extractDreamElements` |
| 1 | human_2 select elements | chip list, `selected_elements` |
| 1 | human_2 select emotions | emotion chip grid, `initial_emotions` |
| 1 | human_1 specify associations | textarea |
| 1 | human_1 specify waking triggers | textarea |
| 2 | model_1 generate suggestions | `suggestPositiveChanges` |
| 2 | human_2 select changes | chip list |
| 2 | human_1 specify reprocess instruction | textarea |
| 2 | model_1 generate ending | `generateReprocessedEnding` |
| 2 | model_1 expand → image prompt | `expandImagePrompt` |
| 2 | model_2 generate 4 images | `generateDreamImages` → `generateImage` ×4 |
| 3 | human_1 specify feedback | feedback box under image grid |
| 3 | model_1 modify prompt | `reviseImagePrompt` |
| 3 | model_2 generate (loop) | `generateDreamImages` new round; "Refine again" |
| 4 | human_2 select image | click image in any round |
| 4 | model_1 generate meditation | `generateMeditation` |
| 4 | human_1 evaluate | approve / comment controls |
| 4 | human_1 generate (audio) | teleprompter + MediaRecorder recording |
| 4 | human_2 select emotions | emotion chip grid, `review_emotions` |
| 5 | model_1 decompose | `decomposeScenes` (validated 4–7) |
| 5 | model_1 expand | `expandBookPrompts` (validated one per scene) |
| 5 | model_2 generate | `generateImage` per scene |
| 5 | tool compose | `composePictureBook` server/compose.js |

## Open choices (defaults taken)

Layout: left rail with the 5 processes, main panel per process, role badges (Therapist / Client) on every control.
Persistence: JSON files. Image model: Claude-drawn SVG stand-in. Process 5 trigger: a "Create picture book" button
enabled once review emotions are saved ("after the session").
