# Analogy Studio

![Screenshot of the rebuilt app](screenshot.webp)

Turn a sentence with a number into familiar data analogies, rank and refine them, then design and assemble an
illustration. This is an implementation of `design.json` ("System X").

## Run

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`), logged in. There are no npm dependencies.

```bash
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # unit tests for the deterministic tools and the CLI-output parser
npm run check        # syntax check of all modules
```

Environment variables: `CLAUDE_MODEL` (optional `--model` for all model calls), `IMAGE_MODEL` (model for the SVG
"text-to-image" step), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS` (default 240000).

Browser walkthrough of all three processes (real model calls, about 3–5 minutes):
`PLAYWRIGHT=…/playwright-core/index.mjs CHROME=…/chrome OUT=/tmp node scripts/walkthrough.mjs http://localhost:3000/`

## Model provider

All language-model steps go through `callModel({system, prompt, schema})` in `server/llm.js`. It runs
`claude -p --output-format json --json-schema … --tools ""`, with `CLAUDECODE` removed from the environment, and
returns `structured_output`. **model_2 (text-to-image)** is `generateImage({prompt, kind})` in the same file. No image
API is available here, so it asks the language model for an SVG; to use a real text-to-image model, replace that one function.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Generate data analogies | `[tool compose]` → analogy_prompt_1 | `public/lib/tools.js#composeAnalogyPrompt` (+ `data/few_shot_examples.json`) |
| | `[model_1 generate]~` → analogy_objects_1 | `server/pipeline.js#generateObjects` |
| | `[model_1 modify]~` → analogy_objects_2 | `server/pipeline.js#correctValues` |
| | `[model_1 modify]~` → analogy_objects_3 | `server/pipeline.js#correctDescriptions` |
| | `[tool execute]` → calculated_analogies_1 | `tools.js#executeCalculations` |
| | `[tool compose]` → analogy_sentences_1 | `tools.js#composeSentences` |
| | `[model_1 modify]~` → analogy_sentences_2 | `server/pipeline.js#polishSentences` + `tools.js#mergePolished` (validation) |
| | `[tool evaluate]` → ranking_scores_1 | `tools.js#evaluateAnalogies` |
| | `[tool rank]` → ranked_analogies_1 | `tools.js#rankAnalogies` |
| | orchestration / streaming | `server/pipeline.js#runProcess1`, `POST /api/analogies` (NDJSON) |
| 2 Rank and refine | `[human specify]` ranking_weights_1 | sliders, `public/app.js#renderWeights` |
| | `[tool evaluate]` → ranking_scores_2 | `app.js#rerank` → `tools.js#evaluateAnalogies` (in the browser) |
| | `[tool rank]` → ranked_analogies_2 | `app.js#rerank` → `tools.js#rankAnalogies` |
| | `[human select]` → chosen_analogy_1 | radio buttons, `app.js#chooseAnalogy` |
| | `[human modify]` → chosen_analogy_2 | textarea `#chosen_analogy` |
| 3 Design and create illustration | `[model_1 generate]~` → theme_1 + design_keywords_1 | `server/pipeline.js#recommendDesign`, `POST /api/design` |
| | `[human modify]` → design_keywords_2 | keyword chip editor, `app.js#renderKeywords` |
| | `[human select]` → selected_keywords_1 | chip checkboxes, `app.js#collectSelectedKeywords` |
| | `[tool compose]` → image_prompts_1 | `tools.js#composeImagePrompts` |
| | `[model_2 generate]~` → illustration_materials_1 | `server/llm.js#generateImage` + `tools.js#sanitizeSvg`, `POST /api/material` |
| | `[human compose]` → illustration_1 | `public/composer.js` (layer composer, SVG/PNG export); materials can also be downloaded as SVG |
