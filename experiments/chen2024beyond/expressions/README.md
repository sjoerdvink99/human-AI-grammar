# System X — data analogies to illustrations

![Screenshot of the rebuilt app](screenshot.webp)

Implemented from the Human-AI grammar design in [`design.json`](design.json). Plan: [`PLAN.md`](PLAN.md); open decisions: [`NOTES.md`](NOTES.md).

## Run

```bash
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # node:test unit tests for the deterministic tool steps
npm run typecheck    # tsc --checkJs over shared/ and public/
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) on `PATH`, logged in. No npm dependencies.
Each model step runs `claude -p --output-format json --json-schema … --system-prompt … --tools ""` with
`CLAUDECODE` removed from the environment (`server/model.js#callModel`). Optional env: `MODEL_1`, `MODEL_2`
(model aliases per role), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.

## Design → code

### Process 1 — generate analogies (button "Generate analogies", panel 1)

| Step | Code |
| --- | --- |
| data_sentence + analogy_settings + few_shot_examples → [tool compose] → analogy_prompt_1 | `shared/tools.js#composeAnalogyPrompt` |
| [model_1 generate]~ → analogy_objects_1* | `server/pipeline.js#generateAnalogyObjects` (`POST /api/p1/generate-objects`) |
| [model_1 modify]~ → analogy_objects_2* | `server/pipeline.js#verifyAnalogyObjects` — fact-check, familiarity (`/api/p1/verify-objects`) |
| [model_1 modify]~ → analogy_objects_3* | `server/pipeline.js#alignUnits` — common base unit (`/api/p1/align-units`) |
| [tool execute] → calculated_analogies_1* | `shared/tools.js#executeAnalogies` |
| [tool compose] → analogy_sentences_1* | `shared/tools.js#composeSentences` |
| [model_1 modify]~ → analogy_sentences_2* | `server/pipeline.js#polishSentences` + `shared/tools.js#preservesNumber` validation (`/api/p1/polish-sentences`) |
| [tool evaluate] → ranking_scores_1* | `shared/tools.js#evaluateAnalogies` (default weights) |
| [tool rank] → ranked_analogies_1* | `shared/tools.js#rankAnalogies` |

### Process 2 — rank and choose (panel 2)

| Step | Code |
| --- | --- |
| [human specify] → ranking_weights_1 | weight sliders, `public/app.js#renderWeights` |
| [tool evaluate] → ranking_scores_2* | `public/app.js#rerank` → `evaluateAnalogies` |
| [tool rank] → ranked_analogies_2* | `public/app.js#rerank` → `rankAnalogies` |
| [human select] → chosen_analogy_1 | click a ranked card, `public/app.js#selectAnalogy` |
| [human modify] → chosen_analogy_2 | textarea + "Use this analogy", `public/app.js#commitChosen` |

### Process 3 — illustrate (panel 3)

| Step | Code |
| --- | --- |
| [model_1 generate]~ → theme_1 + design_keywords_1 | `server/pipeline.js#generateTheme` (`/api/p3/theme`), `public/app.js#runTheme` |
| [human modify] → design_keywords_2 | add (+) / remove (×) chips, `public/app.js#renderKeywords` |
| [human select] → selected_keywords_1* | toggle chips, `public/app.js#renderKeywords` |
| [tool compose] → image_prompts_1* | `shared/tools.js#composeImagePrompts` |
| [model_2 generate]~ → illustration_materials_1* | `server/pipeline.js#generateIllustrationMaterial` + `sanitizeSvg` (`/api/p3/material`) |
| [human compose] → illustration_1 | canvas composer + PNG export, `public/app.js#renderStage`, `#exportPng` |
