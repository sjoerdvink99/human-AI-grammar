# PLAN — System X

The design has no goal, description, representation descriptions, references or images. Only the
seven expressions are given. Every identifier is opaque (`r1`…`r28`), so the plan begins with an
interpretation of what they contain. The types and the flow of the expressions guided it.

## Interpretation

The shape of the design is: a text instruction plus numeric settings → model_2 generates many texts
→ model_3 extracts text from each → model_4 makes one image per text. Then a human picks one,
selects a piece of its text, a tool returns images, and the text is modified in two ways (model_5
uses a described picture, model_6 uses an instruction). This reads as an **image‑prompt
exploration studio**. The user states an idea. The system writes candidate text‑to‑image prompts,
extracts each prompt's keywords, and renders each prompt. The user then refines one image by
working on its keywords.

No image-generation API is available, so model_4 is implemented as a Claude call that **draws an
SVG illustration** of the prompt.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | instruction language | the user's idea / goal for an image | `public/app.js` `state.idea` |
| r2 | instruction numeric* | generation settings: `count` (1–6 variants), `divergence` (0–1), `detail` (0–1); the versions r2_1…r2_5 are edits of the same settings panel | `state.settings` |
| r3, r8, r18, r22, r26 | artifact language* | candidate text‑to‑image prompts | `batch.items[].prompt` |
| r4, r9, r19, r23, r27 | artifact language* | keyword list extracted from each prompt (each keyword must occur verbatim in the prompt) | `batch.items[].keywords` |
| r5, r10, r20, r24, r28 | artifact visual* | one rendered (SVG) image per prompt | `batch.items[].image` |
| r6 | artifact visual | an uploaded reference image | `state.refUpload` |
| r7 | artifact language | model description of r6 | `batch.sourceDescription` |
| r11 | artifact visual | the current image | `state.current.image` |
| r12 | artifact language | the current prompt | `state.current.prompt` |
| r13 | artifact language* | the current prompt's keywords | `state.current.keywords` |
| r14 | selection language | one keyword selected from r13 | `state.keyword` |
| r15 | artifact visual* | library images retrieved for the keyword | `state.references` |
| r16 | artifact visual | the reference image the user picks from r15 | `state.reference` |
| r17 | artifact language | description of r16 focused on the keyword | `batch.sourceDescription` |
| r21 | instruction language | free‑text edit instruction | edit field |
| r25 | instruction language | a "new direction" instruction | new‑direction field |

## Transformations (process order)

| process | step | function / component | file |
|---|---|---|---|
| 1 | model_2 generate~ | `generatePrompts` → `POST /api/generate` | `server/steps.js` |
| 1 | model_3 extract | `extractKeywords` → `POST /api/extract` | `server/steps.js` |
| 1 | model_4 generate~ | `renderImage` → `POST /api/render` | `server/steps.js` |
| 2 | model_1 translate~ | `describeImage` → `POST /api/translate` (uploaded image) | `server/steps.js` |
| 2 | model_2 / model_3 / model_4 | same as process 1, with r7 included in model_2's context | |
| 3 | human select | "Select" button on a candidate card → `selectCandidate` | `public/app.js` |
| 4 | human select | click a keyword chip in the workspace → `selectKeyword` | `public/app.js` |
| 4 | tool execute | `retrieveImages` (keyword search over the image library) → `POST /api/retrieve` | `server/library.js` |
| 5 | human select | click a reference image → `useReference` | `public/app.js` |
| 5 | model_1 translate~ | `describeImage` with keyword focus | `server/steps.js` |
| 5 | model_5 modify~ | `modifyByReference` → `POST /api/modify/reference` | `server/steps.js` |
| 5 | model_3, model_4 | as above | |
| 5 | human select (loop) | "Use this" on a variant → becomes the new current; old current kept in history | `public/app.js` |
| 6 | human specify | edit‑instruction field | `public/app.js` |
| 6 | model_6 modify~ | `modifyByInstruction` → `POST /api/modify/instruction` | `server/steps.js` |
| 6 | model_3, model_4, human select (loop) | as above | |
| 7 | human specify | new‑direction field plus the settings | `public/app.js` |
| 7 | model_2 generate~ | `generatePrompts` with the current prompt as context | `server/steps.js` |
| 7 | model_3, model_4 | as above | |

Each model role (model_1…model_6) has its own system prompt and output schema. Every model call goes
through one function, `callModel` in `server/model.js`, which spawns `claude -p --output-format json`
with `CLAUDECODE` removed from the environment.

## Images
The design has no images.

## Open choices (defaults taken)
- Stack: Node 20 + Express backend, plain HTML/CSS/ES‑module frontend (no build step), `node:test` for tests.
- Model provider: the local Claude Code CLI, behind `callModel`.
- Image generation: Claude writes SVG, which is sanitized and validated server-side.
- Persistence: the image library (used by the tool step) is saved to `data/library.json`. Session state lives in the browser.
- Layout: a left column for the start form and settings, a centre workspace for the current image, and a right column for candidate batches.
- Processes 2 and 7 end in galleries with no select step. Their cards get the same "Select" button as process 1 (process 3). Without it their output would be a dead end. This is noted as a deviation.
