# System X — chart exploration graph

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar, 15 processes). You start from a Vega-Lite chart. Every
change becomes a new node in a graph of charts. You branch from any node by:

- asking the model to edit it,
- asking it to suggest better instructions,
- asking it to build a widget panel,
- tweaking literal values in the code,
- editing the code directly,
- combining several charts deterministically,
- asking the model to blend or compare several charts,
- following up on a comparison point.

You can also regenerate or delete nodes.

## Run

```bash
npm install
npm run dev          # API on :3001 (Express) + UI on :5173 (Vite) → open http://localhost:5173
npm test             # unit tests for the deterministic tools
npm run typecheck
npm run build && npm start   # production: one server on :3001 serving the built UI
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, run with `CLAUDECODE` unset). Change
the provider in `server/model.ts` → `callModel()`. Optional env vars: `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

End-to-end walkthrough of all processes (needs Playwright installed somewhere):
`NODE_PATH=<dir>/node_modules CHROME=<chromium path> node scripts/e2e-walkthrough.cjs` while `npm run dev` runs.

## How to use

- **Select one chart:** click it in the graph. The inspector on the right has the tabs *Ask AI*, *Widgets*,
  *Tweak values*, *Code* and *Versions*, plus *Regenerate* and *Delete* buttons.
- **Select several charts:** Shift-, ⌘- or Ctrl-click them. The selection panel offers *Side by side*, *Stacked*,
  *Overlay*, *Blend into a new chart* and *Compare*.

## Design → code map

Representations are typed in `src/lib/types.ts`, and comments there name their design ids (r1 … r49).

| Process | Transformation | Implementation |
| --- | --- | --- |
| P1 | `[tool_2 execute]` r1→r2 | `execute()` in `src/lib/execute.ts` |
| P1 | `[tool_1 compose]` →r3_1 | `addChart()` in `src/store.tsx`, called from `StartPanel.tsx` |
| P2 | `[human select]` r4 | node click in `GraphView.tsx` |
| P2 | `[tool_1 extract]` r1 | `effectiveCode(node)` in `src/lib/effective.ts` |
| P2 | `[human specify]` r5 | textarea in `InstructionBox` (`Inspector.tsx`) |
| P2 | `[tool_1 compose]` r6 + `[model modify]~` r7 | `modifyPrompt` (`server/prompts.ts`), `POST /api/modify` (`server/index.ts`) |
| P2 | `[tool_2 execute]` r8 + `[tool_1 compose]` r3_2 | `addChart()` |
| P3 | `[tool_1 compose]` r9 + `[model generate]~` r10* | `suggestPrompt`, `POST /api/suggest` |
| P3 | `[human select]` r11 + `[tool_1 compose]` r5_2 | suggestion buttons in `InstructionBox` replace the instruction |
| P4 | `[model generate]~` r12 | `widgetDesignPrompt`, first step of `POST /api/widgets` |
| P4 | `[tool_1 compose]` r13 + `[model generate]~` r14 | `widgetTemplatePrompt`, second step of `POST /api/widgets` |
| P4 | `[tool_2 execute]` r15, `[tool_1 translate]` r16, `[tool_1 compose]` r3_3 | `instantiate()` (`src/lib/widgets.ts`), `WidgetPanel`, `addChart()` |
| P5 | `[human specify]` r17 → `[tool_1 modify]` r14_2 → `[tool_2 execute]` (loop) | `WidgetPanel` → `updateAndRun()` → `instantiate()` + `execute()` |
| P6 | `[tool_1 extract]` r18, `[tool_1 translate]` r19 | `extractLiterals()` (`src/lib/literals.ts`), `TweakPanel` |
| P7 | `[human specify]` r20 → `[tool_1 modify]` r14_3 → `[tool_2 execute]` (loop) | `TweakPanel` → `applyLiterals()` + `execute()` |
| P8 | `[human select]` r21 + `[human specify]` r22 | multi-select + operator buttons in `SelectionPanel.tsx` |
| P8 | `[tool_1 extract]` r23, execute r24, compose r3_4 | `combineSpecs()` (`src/lib/combine.ts`), `addChart()` |
| P9 | `[human modify]` r23_2 → `[tool_2 execute]` (loop) | `CodePanel` (*Code* tab) → `updateAndRun()` |
| P10 | select r25, extract r26*, compose r27 | `SelectionPanel` `blend()` |
| P10 | `[model generate]~` r28 → `[model generate]~` r29 | `blendInstructionPrompt`, `blendCodePrompt`, `POST /api/blend` |
| P10 | execute r30, compose r3_5 | `addChart()` with two parents |
| P11 | select, extract r32, specify r33, compose r34, `[model extract]~` r35 | *Extract part* in `InstructionBox`, `extractPrompt`, `POST /api/extract` |
| P11 | execute r36, compose r3_6 | `addChart()` |
| P12 | select r37, extract r38*, compose r39, `[model extract]~` r40 | `SelectionPanel` `compare()`, `comparePrompt`, `POST /api/compare` |
| P13 | `[human select]` r41 → `[tool_1 extract]` r42 | clicking a point or chip in `ComparePanel.tsx` |
| P13 | specify r43, compose r44, `[model modify]~` r45, execute r46, compose r3_7 | follow-up box in `ComparePanel` → `/api/modify` → `addChart()` |
| P14 | select r47, extract parent r1 + r5, compose r48, `[model modify]~` r7_2, execute r8_2 | *Regenerate* in `NodeActions` (`Inspector.tsx`) |
| P14 | `[tool_1 modify]` r3_8 | `updateAndRun()` replaces the node's content; the old version goes to `node.history` (*Versions* tab) |
| P15 | select r49 + `[tool_1 modify]` r3_9 | *Delete* → reducer `deleteNode` in `src/store.tsx` |

Output from every generative step is validated on the server before it reaches the UI:

- **Specs:** JSON is parsed and compiled with Vega-Lite. If that fails, the model gets one retry with the error.
- **Widgets:** the widget list is sanitised, and the template must contain placeholders and compile once its
  defaults are filled in.
- **Comparisons:** each comparison point must refer to at least one compared node.
