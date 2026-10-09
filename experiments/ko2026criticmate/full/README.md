# System X: stagewise UI co-critique

![Screenshot of the rebuilt app](screenshot.webp)

A collaborative heuristic evaluation of a single mobile UI screenshot. The AI analysis is split into editable **Perception**, **Comprehension**, and **Projection** stages. The app is built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm start            # http://localhost:5173
npm test             # validators, prompt builders, and a jsdom UI smoke test
node scripts/e2e.mjs # with the server running: walks process 1 end to end with real model calls
```

Model calls use the locally installed Claude Code CLI (`claude -p --output-format json --json-schema …`, started with `CLAUDECODE` removed). All calls go through `callModel()` in `server/llm.mjs`, so the provider can be swapped there. Optional environment variables: `MODEL_1`, `MODEL_2` (a `--model` for each role), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, and `PORT`.

Click **Load sample** to try the bundled checkout screenshot (`public/samples/checkout.png`).

## Design → code map (process 1, "Stagewise UI co-critique")

| # | Transformation | Code |
|---|---|---|
| — | inputs `screenshot_1`, `task_1`, `default_guidelines_1*` | `renderSetup()` in `public/app.js`; `server/defaults.mjs` |
| 1 | `[model_1 extract]` → `sections_1*` | `POST /api/sections` (`server/index.mjs`), `extractSectionsPrompt`, `validateSections` |
| 2 | `[human modify]` → `sections_2*` | `renderSections()` with box redraw (`installDrawing()`) |
| 3 | `[model_1 extract]` → `components_1*` | `POST /api/components`, `extractComponentsPrompt`, `validateComponents` |
| 4 | `[human modify]` → `components_2*` | `renderComponents()` |
| 5 | `[model_1 generate]~` → `component_analyses_1*` | `POST /api/component-analyses`, `generateComponentAnalysesPrompt`, `validateComponentAnalyses` |
| 6 | `[human modify]` → `component_analyses_2*` | `renderComponentAnalyses()` |
| 7 | `[model_1 compose]~` → `section_analyses_1*` | `POST /api/section-analyses`, `composeSectionAnalysesPrompt`, `validateSectionAnalyses` |
| 8 | `[human modify]` → `section_analyses_2*` | `renderSectionAnalyses()` |
| 9 | `[human specify]` → `priorities_1` (+ `default_guidelines_1*`) | `renderGuidelines()`, priorities textarea and defaults list |
| 10 | `[model_2 compose]~` → `guidelines_1*` | `POST /api/guidelines`, `composeGuidelinesPrompt`, `validateGuidelines` |
| 11 | `[human specify]` → `guideline_notes_1` | `renderGuidelines()`, revision notes |
| 12 | `[model_2 modify]~` → `guidelines_1*` (loop) | `POST /api/guidelines/revise`, `reviseGuidelinesPrompt`; rounds are kept in `guideline_history` |
| 13 | `[model_2 evaluate]~` → `section_gaps_1*` | `POST /api/section-gaps`, `evaluateSectionsPrompt`, `validateSectionGaps` |
| 14 | `[human modify]` → `section_gaps_2*` | `renderGaps('section_gaps')` |
| 15 | `[model_2 evaluate]~` → `component_gaps_1*` | `POST /api/component-gaps`, `evaluateComponentsPrompt`, `validateComponentGaps` |
| 16 | `[human modify]` → `component_gaps_2*` | `renderGaps('component_gaps')` |
| 17 | `[model_2 compose]~` → `root_causes_1*` | `POST /api/root-causes`, `composeRootCausesPrompt`, `validateRootCauses`; shown read-only |
| 18 | `[model_2 generate]~` → `critiques_1*` | `POST /api/critiques`, `generateCritiquesPrompt`, `validateCritiques`; runs right after step 17 |
| 19 | `[human modify]` → `critiques_2*` | `renderCritiques()`, with Markdown/JSON export |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
