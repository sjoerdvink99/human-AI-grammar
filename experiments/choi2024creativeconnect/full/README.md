# System X — reference recombination for graphic designers

![Screenshot of the rebuilt app](screenshot.webp)

Built from the Human-AI grammar design in [`design.json`](design.json). Designers import reference images. The system
extracts conceptual keywords and the arrangement of the main elements, and the designer organizes them on a mood board.
The system can recommend related keywords. Selected keywords (with or without a reference arrangement) are then recombined
into three idea descriptions with images and low-fidelity sketches, and the designer can ask for more sketches of one idea.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) installed and logged in. No API key needed.

```bash
npm install
npm run build && npm start          # http://localhost:3021
# or, for development (Vite on :5173, API on :3021):
npm run dev
```

Environment: `PORT`, `MODEL_DEFAULT` (overrides every role), `MODEL_1` … `MODEL_6` (per role, e.g. `MODEL_5=opus`),
`MODEL_CONCURRENCY` (default 4), `MODEL_TIMEOUT_MS` (default 240000).

Checks: `npm run typecheck`, `npm test` (deterministic tools, validation, board composition),
`node scripts/ui-smoke.mjs <image>` (browser walkthrough of processes 1, 2, 3, 4, 6 against a running server; makes real model calls).

## Model provider

Every model step goes through `callModel()` in [`server/model.ts`](server/model.ts). It runs
`claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Each role's
configuration (system prompt and default model) is in [`server/roles.ts`](server/roles.ts). To use another provider,
replace `runClaude()` inside `callModel()`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Extract & organize | `[tool_1 decompose]` 3×3 patches | `tool1Decompose` — server/tools.ts |
| | `[model_1 translate]~` captions | `model1Caption` — server/process1.ts |
| | `[model_2 extract]` keywords | `model2ExtractKeywords` — server/process1.ts |
| | `[model_3 extract]` segments | `model3Segment` — server/process1.ts |
| | `[tool_2 extract]` arrangement | `tool2Extract` — server/tools.ts |
| | `[human select]` keywords | keyword chips in `ImportPanel` — client/src/ImportPanel.tsx |
| | `[tool_4 compose]` | reducer `composeImport` — client/src/state.ts |
| | `[human modify]` mood board | drag / remove in `MoodBoard` — client/src/MoodBoard.tsx (reducer `move`, `remove`) |
| 2 Recommend | `[model_2 expand]~` | `model2Recommend` — server/process2.ts; `KeywordsPanel` |
| | `[human select]` | recommendation chips — client/src/KeywordsPanel.tsx |
| | `[tool_4 compose]` | reducer `composeKeywords` (source `recommended`) |
| 3 Manual keyword | `[human specify]` | “+ Note” on a reference (MoodBoard.tsx) or the manual form (KeywordsPanel.tsx) |
| | `[tool_4 compose]` | reducer `composeKeywords` (source `manual`) |
| 4 Merge with arrangement | `[human select]` | click notes + “Use layout” on a reference, then Merge — MoodBoard.tsx / ResultsPanel.tsx |
| | `[model_4 generate]~` | `model4GenerateIdeas` — server/recombine.ts |
| | `[tool_3 expand]` | `tool3Expand` — server/tools.ts |
| | `[model_4 match]` | `model4Match` — server/recombine.ts |
| | `[model_5 generate]~` | `model5Render` — server/recombine.ts |
| | `[model_6 translate]` | `model6Sketch` — server/recombine.ts |
| 5 Merge without arrangement | `[human select]` | Merge with no layout chosen |
| | `[model_4 generate]~` ideas | `model4GenerateIdeas` |
| | `[model_4 generate]~` layouts | `model4GenerateLayout` — server/recombine.ts |
| | `[model_5 generate]~`, `[model_6 translate]` | `model5Render`, `model6Sketch` |
| 6 More sketches | `[human select]` | “More sketches” on an idea card (process 4 results) — ResultsPanel.tsx |
| | `[tool_3 select]` | `tool3Select` — server/tools.ts |
| | `[model_4 match]`, `[model_5 generate]~`, `[model_6 translate]` | `runProcess6` — server/recombine.ts |

Pipelines: `runProcess1`, `runProcess4`, `runProcess5`, `runProcess6`. HTTP routes are in server/index.ts. Shared types are
named after the design's identifiers in shared/types.ts.
