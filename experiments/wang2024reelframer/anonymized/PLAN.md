# PLAN — implementing "System X" (design.json)

The design has no goal, no description, no representation descriptions, no references and no images.
Only the structure of three connected processes is given. I therefore infer an application
whose structure fits the expressions exactly, and record every inference here and in NOTES.md.

## Inferred application: a learning-material → illustrated storybook studio

The design's shape is: a source text (r1) → extracted structure (r2) → a human picks one category
(r3) → a generated, editable plan (r4) → a prompt (r5) → a generated text (r6) → a matcher model
(model_2, non-generative) finds spans (r7*) that are turned into a visual (r8) → the human edits the
text and re-checks. Then a visual-design record (r9) produces two image collections (r11*, r12*)
via a separate image model (model_3), and finally per-page records (r13*) with images (r15*) are
composed into a multimodal artifact (r16). This reads naturally as turning learning material into
an illustrated children's storybook, with an alignment check that the story actually teaches the
chosen concept. That is the default I take.

## Stack (repository was empty)

- Node 20 + Express backend (`server/`), vanilla ES-module frontend (`public/`), no build step.
- Every model step goes through one function `callModel()` in `server/provider.js`, which runs
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
  Swap the provider by replacing that one function.
- model_1 (text LLM) = `sonnet`; model_2 (matcher) = `haiku` with a strict extract-quotes prompt;
  model_3 (image generator) = `sonnet` producing SVG illustrations (no raster image API available).
  All overridable via env vars `MODEL_1`, `MODEL_2`, `MODEL_3`.
- Tests: `node --test` for the deterministic tool steps and validators.
- Persistence: project state kept in the browser (localStorage); backend is stateless.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 `source` | artifact language | learning material pasted by the user (article, textbook passage) | `public/app.js` state.source |
| r2 `concepts` | artifact record | `{topic, concepts:[{id,name,explanation}]}` extracted from r1 | `server/schemas.js` validateConcepts |
| r3 `focus` | selection categorical | id of one concept from r2 (fixed set = extracted concepts) | state.focus |
| r4 `plan` | artifact record | `{title, audienceAge, learningGoal, setting, characters[], beats[{id,summary}]}` | validatePlan |
| r5 `storyPrompt` | instruction language | prompt composed from r4 by code | `server/tools.js` composeStoryPrompt |
| r6 `story` | artifact language | the story text, paragraphs | state.story |
| r7 `matches` | selection language * | for each plan beat, exact quote(s) from r6 that realize it (validated to occur in r6) | validateMatches |
| r8 `alignmentView` | artifact visual | SVG coverage chart (beats × covered) + highlighted story | `public/views.js` renderAlignment |
| r9 `visualDesign` | artifact record | `{artStyle, palette[], characters[{name,appearance}], settings[{name,look}]}` | validateVisualDesign |
| r10 `assetPrompts` | instruction language * | one prompt per character and per setting | composeAssetPrompts |
| r11 `characterImages` | artifact visual * | one SVG per character | state.characterImages |
| r12 `settingImages` | artifact visual * | one SVG per setting | state.settingImages |
| r13 `pages` | artifact record * | `{page, text, scene, characters[], setting}` | validatePages |
| r14 `pagePrompts` | instruction language * | one prompt per page | composePagePrompts |
| r15 `pageImages` | artifact visual * | one SVG illustration per page | state.pageImages |
| r16 `storybook` | artifact multimodal | page-by-page book (text + image), viewable and downloadable as HTML | composeStorybook |

## Transformations

| # | step | function / component | file |
| --- | --- | --- | --- |
| P1.1 | model_1 extract r1→r2 | `extractConcepts` / POST /api/extract | server/steps.js |
| P1.2 | human select r3 | concept buttons | public/app.js |
| P1.3 | model_1 generate r4 | `generatePlan` / POST /api/plan | server/steps.js |
| P1.4 | human modify r4_1→r4_2 | plan editor form | public/app.js |
| P1.5 | tool compose r5 | `composeStoryPrompt` | server/tools.js |
| P1.6 | model_1 generate r6 | `generateStory` / POST /api/story | server/steps.js |
| P1.7 | model_2 match r7* | `matchStory` / POST /api/match | server/steps.js |
| P1.8 | tool translate r8 | `renderAlignment` | public/views.js |
| P1.9 | human modify r6_1→r6_2 | story textarea + "Save & re-check" (re-runs P1.7–P1.8) | public/app.js |
| P2.1 | model_1 generate r9 | `generateVisualDesign` / POST /api/visual-design | server/steps.js |
| P2.2 | tool compose r10* | `composeAssetPrompts` | server/tools.js |
| P2.3 | model_3 generate r11*, r12* | `generateImage` ×N / POST /api/assets | server/steps.js |
| P2.4 | human modify r9 | visual-design editor + "Save & regenerate images" | public/app.js |
| P3.1 | model_1 generate r13* | `generatePages` / POST /api/pages | server/steps.js |
| P3.2 | tool compose r14* | `composePagePrompts` | server/tools.js |
| P3.3 | model_3 generate r15* | `generateImage` ×N / POST /api/page-images | server/steps.js |
| P3.4 | tool compose r16 | `composeStorybook` | server/tools.js |

## Triggers (design has no process descriptions; chosen defaults)

- Process 1 starts when the user pastes material and clicks "Extract concepts".
- Process 2 starts from the "Continue to illustrations" button once a story (r6_2) exists.
- Process 3 starts from "Make the storybook" once character and setting images exist.
- The human-modify steps re-run the following steps on "Save" and can be repeated.

## Images

The design lists no images.

## Open choices and defaults taken

provider = local Claude CLI; persistence = localStorage; layout = four-tab stepper
(Source & plan · Story · Illustrations · Storybook); images = model-generated SVG rendered via `<img>`
(scripts cannot run); concurrency for image calls = 3.
