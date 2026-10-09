# System X — guided UI critique

![Screenshot of the rebuilt app](screenshot.webp)

Upload a screenshot of a user interface and describe the user's task. The app walks through the process in
`design.json`: **model_1** (UI analyst) segments the screen into sections and components and analyses them; you
review each result; **model_2** (design critic) tailors guidelines to your priorities, finds gaps at section and
component level, composes root causes, and writes critiques that you edit and export.

## Run

```bash
npm start            # http://localhost:3000, uses the local `claude` CLI for every model step
npm run start:mock   # same UI with canned model outputs (no CLI calls)
npm test             # walks the whole process through the API with the mock provider
npm run check        # syntax check
```

Requirements: Node ≥ 18 and a logged-in Claude Code CLI (`claude`) on the PATH. No npm dependencies.
Environment: `PORT`, `MODEL_PROVIDER` (`claude-cli` | `mock`), `MODEL_1`, `MODEL_2` (model per role, e.g. `sonnet`),
`MODEL_TIMEOUT_MS`. A sample screenshot is in `samples/booking.png`.

Each model call takes roughly 20–90 s. Session state is kept in the browser's localStorage; "New session" clears it.

## Provider

All model steps go through `callModel()` in `lib/model.mjs`. It runs
`claude -p --output-format json --json-schema <schema> --system-prompt <role prompt>` with `CLAUDECODE` removed from the
environment, sends the prompt on stdin, and lets the CLI use only the `Read` tool on the uploads folder so it can view
the screenshot. Replace that function to switch providers.

## Design → code map

| # | Transformation (design.json) | Code |
|---|---|---|
| 1 | `[model_1 extract]` screenshot + task + default_guidelines → sections_1 | `extractSections` in `lib/steps.mjs` |
| 2 | `[human modify]` sections_1 → sections_2 | stage "Sections" in `public/app.js` (card editor + drag/resize/draw boxes on the screenshot) |
| 3 | `[model_1 extract]` → components_1 | `extractComponents` |
| 4 | `[human modify]` → components_2 | stage "Components" |
| 5 | `[model_1 generate]~` → component_analyses_1 | `generateComponentAnalyses` |
| 6 | `[human modify]` → component_analyses_2 | stage "Component analyses" |
| 7 | `[model_1 compose]~` → section_analyses_1 | `composeSectionAnalyses` |
| 8 | `[human modify]` → section_analyses_2 | stage "Section analyses" |
| 9 | `[human specify]` → default_guidelines_1 + priorities_1 | stage "Priorities" |
| 10 | `[model_2 compose]~` → guidelines_1 | `composeGuidelines` |
| 11 | `[human specify]` → guideline_notes_1 | stage "Guidelines", notes field |
| 12 | `[model_2 modify]~` → guidelines_1 (loop) | `modifyGuidelines`; "Revise guidelines with notes" (earlier rounds kept and restorable) |
| 13 | `[model_2 evaluate]~` → section_gaps_1 | `evaluateSectionGaps` |
| 14 | `[human modify]` → section_gaps_2 | stage "Section gaps" |
| 15 | `[model_2 evaluate]~` → component_gaps_1 | `evaluateComponentGaps` |
| 16 | `[human modify]` → component_gaps_2 | stage "Component gaps" |
| 17 | `[model_2 compose]~` → root_causes_1 | `composeRootCauses` (shown while critiques are generated) |
| 18 | `[model_2 generate]~` → critiques_1 | `generateCritiques` (runs right after 17) |
| 19 | `[human modify]` → critiques_2 | stage "Critiques" (edit, add, delete, sort, export Markdown/JSON) |

`STEP_INPUTS` in `server.mjs` lists the representations each model step receives. These are exactly the ones in the
state before that step.
