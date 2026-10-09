# System X — concept map builder

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). Paste a document; a model extracts concepts and a
reference concept graph; you build your own concept map from them, link concepts with model-suggested
relation labels, edit the map, and turn it into text.

## Run

```bash
npm install
npm run dev        # server on :3001 (model calls) + Vite on :5173
# or
npm run build && npm start   # single server on :3001
npm test           # vitest
npm run typecheck
```

Model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`, with
`CLAUDECODE` removed from the environment). Swap provider in `server/model.ts` → `callModel()`.
Optional env: `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, `PORT`.

## Design → code

| process | transformation | code |
| --- | --- | --- |
| 1 | `[model_1 extract]` r1 → r2*, r3 | `server/steps.ts` `extractConcepts` (+ `validateExtract`), `POST /api/extract` |
| 1 | `[human select]` → r4* | concept checkboxes in `src/client/App.tsx` |
| 1 | `[tool_1 compose]` → r5 | `src/shared/tool1.ts` `composeMap` |
| 2 | `[tool_1 match]` r2*, r5 → r6* | `tool1.ts` `matchSuggestions` (Suggestions list) |
| 2 | `[human select]` → r7 | click a suggestion (`App.tsx`) |
| 2 | `[tool_1 modify]` → r5 | `tool1.ts` `addConcept` |
| 3 | `[human select]` → r8 | click a map node in Link mode (`App.tsx` `onMapNode`) |
| 3 | `[tool_1 match]` → r9* | `tool1.ts` `matchLinkTargets` (list in `LinkPanel.tsx`, dashed highlights in both graphs) |
| 3 | `[human select]` → r10 | click a candidate (list, map node, or reference-graph node) |
| 3 | `[model_2 assign]` → r11* | `server/steps.ts` `assignRelations`, `POST /api/assign` |
| 3 | `[human assign]` → r12 | relation chips / dropdown in `LinkPanel.tsx` |
| 3 | `[tool_2 generate]` → r13 | `src/shared/tool2.ts` `realizeProposition` |
| 3 | `[tool_1 modify]` → r5 | `tool1.ts` `addLink` |
| 4 | `[human select]` → r14 | click a node/edge in Edit mode |
| 4 | `[human modify]` → r5 | `src/client/components/Inspector.tsx` + `src/shared/mapEdits.ts` |
| 5 | `[tool_2 select]` r5 → r15* | `tool2.ts` `selectChains` |
| 5 | `[tool_2 generate]` → r16* | `tool2.ts` `generateSentences` |
| 5 | `[tool_2 compose]` → r17* | `tool2.ts` `composeParagraphs` |
| 5 | `[tool_2 compose]` → r18* | `tool2.ts` `composeSections` (TextPanel, "Generate text from map") |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
