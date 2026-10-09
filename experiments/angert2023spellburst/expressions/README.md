# System X

![Screenshot of the rebuilt app](screenshot.webp)

A node-based creative-coding environment built from `design.json` (Human-AI grammar, 15 processes).
Each node in the history graph is a version of a p5.js sketch with its rendering; edges are the operations that produced it
(prompt modification, semantic sliders, duplicate/branch, merge, extraction, comparison-driven modification).

## Run

```bash
npm install
npm run dev          # Express API on :3001 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Model calls go through the locally installed Claude Code CLI (`claude -p --output-format json`, launched with `CLAUDECODE` removed).
Environment: `MODEL` (default `sonnet`), `FAST_MODEL` for autocomplete (default `haiku`), `MODEL_TIMEOUT_MS`, `MODEL_PROVIDER`.
To swap providers, replace `callModel()` in `server/model.js`.

Checks: `npm run typecheck`, `npm test` (validators), `node scripts/e2e.mjs http://localhost:3011/ docs` (walks every process in a headless browser with real model calls; set `CHROME_PATH` to use an existing Chromium).

## Using it

- **New sketch** (right panel when nothing is selected): write p5.js code → *Run & add to history*.
- Click a node to select it. Shift/⌘-click to select several. Click an edge to inspect the operation.
- Single node: *Modify* (with prompt autocomplete), *Modify with sliders* (semantic sliders), *Extract*, *Duplicate*, *Branch as sibling*, *Delete*.
- Several nodes: *Merge into a new sketch*, *Compare* (then pick a compared sketch in the comparison panel to modify it).
- Edge of a prompt modification: *Regenerate output* (the target node gets a new version; earlier versions stay selectable).

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[tool_2 execute]` | `executeSketch()` — `src/execute.ts` |
| 1 | `[tool_1 compose]` history | `addSource()` → `composeNode()` — `src/App.tsx`, `src/history.ts` |
| 2 | `[human select]` | node click — `src/components/HistoryView.tsx` |
| 2 | `[tool_1 extract]` | `nodeCode()` — `src/history.ts` |
| 2 | `[human specify]` | "Modify with a prompt" field — `NodeInspector` in `src/App.tsx`, `src/components/PromptInput.tsx` |
| 2 | `[tool_1 compose]` modification_request | `api.modify()` — `src/api.ts` |
| 2 | `[model modify]~` | `modifyCode()` — `server/prompts.js` (`POST /api/modify`) |
| 2 | `[tool_2 execute]` + `[tool_1 compose]` | `executeAndCompose()` in `modifyNode()` — `src/App.tsx` |
| 3 | `[tool_1 compose]` autocomplete_request + `[model generate]~` | `PromptInput.request()` → `autocomplete()` — `server/prompts.js` |
| 3 | `[human select]` + `[tool_1 compose]` | suggestion click / Tab → `accept()` — `src/components/PromptInput.tsx` |
| 4 | `[model generate]~` semantic_map | `semanticMap()` — `server/prompts.js` |
| 4 | `[tool_1 compose]` + `[model generate]~` parameterized_code | `semanticCode()` — `server/prompts.js` |
| 4 | `[tool_2 execute]`, `[tool_1 translate]`, `[tool_1 compose]` | `semanticNode()` — `src/App.tsx`; `SemanticControls` — `src/components/ParamControls.tsx` |
| 5 | `[human specify]` → `[tool_1 modify]` → `[tool_2 execute]` (loop) | slider → `setSemanticValues()` — `src/params.ts` → `reexecuteInPlace()` — `src/App.tsx` |
| 6 | `[tool_1 extract]` → `[tool_1 translate]` | `extractGlobals()`, `globalRange()` — `src/params.ts`; `GlobalControls` |
| 7 | `[human specify]` → `[tool_1 modify]` → `[tool_2 execute]` (loop) | `setGlobalValues()` — `src/params.ts` → `reexecuteInPlace()` |
| 8 | `[human select]`, `[human specify]` branch_operation, extract, execute, compose | *Duplicate* / *Branch as sibling* → `branchNode()` — `src/App.tsx` |
| 9 | `[human modify]` → `[tool_2 execute]` (loop) | editable `CodeEditor` + *Run* on duplicate nodes — `NodeInspector` |
| 10 | select*, extract*, compose, `[model generate]~` ×2, execute, compose | `mergeNodes()` — `src/App.tsx`; `mergePrompt()`, `mergeCode()` — `server/prompts.js` |
| 11 | select, extract, specify, compose, `[model extract]~`, execute, compose | `extractFromNode()` — `src/App.tsx`; `extractElement()` — `server/prompts.js` |
| 12 | select*, extract*, compose, `[model extract]~` | `compareNodes()` — `src/App.tsx`; `compare()` — `server/prompts.js`; `ComparisonPanel` |
| 13 | select target, extract, specify, compose, `[model modify]~`, execute, compose | `ComparisonPanel` → `comparisonModify()` — `src/App.tsx` |
| 14 | select operator, extract, compose, `[model modify]~`, execute, `[tool_1 modify]` | `OperatorInspector` → `regenerate()` → `addVersion()` — `src/App.tsx`, `src/history.ts` |
| 15 | select → `[tool_1 modify]` | `removeNode()` → `deleteNode()` — `src/App.tsx`, `src/history.ts` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
