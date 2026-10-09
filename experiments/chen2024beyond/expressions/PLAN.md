# Plan — System X (data analogy + illustration authoring)

The design has no goal, descriptions, representation descriptions, references or images.
From the identifiers, I read it as: **turn a sentence about a data value into concrete,
ranked analogies ("that is about 3 times the area of Wales"), let a person tune the ranking,
pick and edit one, then generate a visual theme, keywords, and illustration materials that
the person composes into an illustration.**

Stack (empty repo): Node 20, zero runtime dependencies (`node:http` server), vanilla ES-module
frontend, shared deterministic tools in `shared/tools.js` (used by server and browser),
`node:test` for tests, `tsc --checkJs` for type checking. All model steps go through
`server/model.js#callModel`, which runs `claude -p --output-format json [--json-schema]`
with `CLAUDECODE` removed from the environment.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| data_sentence | instruction language | a sentence stating a quantity, e.g. "The Amazon lost 11,568 km² of forest in 2022." | `public/app.js` (state.dataSentence) |
| analogy_settings | instruction record | `{audience, count, domains, analogyStyle, locale}` | `public/app.js` form; `shared/tools.js` type |
| few_shot_examples | artifact language * | editable list of example analogy sentences | `public/app.js` |
| analogy_prompt | instruction language | prompt text composed from the three above | `shared/tools.js#composeAnalogyPrompt` |
| analogy_objects (v1–v3) | artifact record * | `{object, description, dimension, target_value, target_unit, object_value, object_unit, familiarity?, source_note?, base_unit?, target_base?, object_base?}` | `server/pipeline.js` |
| calculated_analogies | artifact record * | object record + `{ratio, ratio_display, direction}` | `shared/tools.js#executeAnalogies` |
| analogy_sentences (v1–v2) | artifact language * | template sentence → polished sentence | `shared/tools.js#composeSentences`, `server/pipeline.js` |
| ranking_scores (v1–v2) | evaluation numeric * | per-sentence metrics (number simplicity, conciseness, readability, familiarity) + weighted total | `shared/tools.js#evaluateAnalogies` |
| ranked_analogies (v1–v2) | artifact language * | sentences sorted by total score | `shared/tools.js#rankAnalogies` |
| ranking_weights | instruction record | `{simplicity, conciseness, readability, familiarity}` sliders 0–1 | `public/app.js` |
| chosen_analogy (v1–v2) | artifact language | picked sentence, then the human-edited version | `public/app.js` |
| theme | artifact language | one-paragraph visual theme | `server/pipeline.js#generateTheme` |
| design_keywords (v1–v2) | artifact record | `{subjects[], styles[], colors[], composition[]}` editable chips | `server/pipeline.js`, `public/app.js` |
| selected_keywords | selection language * | keywords toggled on by the person | `public/app.js` |
| image_prompts | instruction language * | one prompt per selected subject keyword, with theme + style/colour keywords | `shared/tools.js#composeImagePrompts` |
| illustration_materials | artifact visual * | SVG images (model_2) | `server/pipeline.js#generateIllustrationMaterial` |
| illustration | artifact visual | canvas composition of materials + analogy text, exportable PNG/SVG | `public/app.js` composer |

## Transformations

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1.1 | tool compose | `composeAnalogyPrompt` | shared/tools.js |
| P1.2 | model_1 generate ~ | `generateAnalogyObjects` | server/pipeline.js |
| P1.3 | model_1 modify ~ | `verifyAnalogyObjects` (fact-check values, add familiarity) | server/pipeline.js |
| P1.4 | model_1 modify ~ | `alignUnits` (express target and object in a common base unit) | server/pipeline.js |
| P1.5 | tool execute | `executeAnalogies` (ratio arithmetic) | shared/tools.js |
| P1.6 | tool compose | `composeSentences` (template) | shared/tools.js |
| P1.7 | model_1 modify ~ | `polishSentences` (numbers must be preserved; validated) | server/pipeline.js |
| P1.8 | tool evaluate | `evaluateAnalogies` with default weights | shared/tools.js |
| P1.9 | tool rank | `rankAnalogies` | shared/tools.js |
| P2.1 | human specify | weight sliders | public/app.js |
| P2.2 | tool evaluate | `evaluateAnalogies` with person's weights (live) | shared/tools.js |
| P2.3 | tool rank | `rankAnalogies` (live) | shared/tools.js |
| P2.4 | human select | click a ranked card | public/app.js |
| P2.5 | human modify | edit textarea + "Use this analogy" | public/app.js |
| P3.1 | model_1 generate ~ | `generateTheme` → theme + keywords | server/pipeline.js |
| P3.2 | human modify | add/remove keyword chips | public/app.js |
| P3.3 | human select | toggle chips | public/app.js |
| P3.4 | tool compose | `composeImagePrompts` | shared/tools.js |
| P3.5 | model_2 generate ~ | `generateIllustrationMaterial` (one SVG per prompt) | server/pipeline.js |
| P3.6 | human compose | drag/scale/layer materials + caption on canvas, export | public/app.js |

## Open choices and defaults taken

- Model provider: local Claude Code CLI behind `callModel` (required by the experiment).
- model_2 (image generation): no image API is available, so model_2 is the same CLI with a
  separate SVG-illustrator configuration; swap `callImageModel` for a real text-to-image model.
- Persistence: in-browser state only (versions kept in memory per step); JSON export of the session.
- Layout: single page, three stacked panels (1 Generate, 2 Rank & choose, 3 Illustrate), each
  showing its intermediate representations so every step is inspectable.
- Pipeline runs step by step from the client so intermediate states and loading states show.

No images in the design. No steps added.
