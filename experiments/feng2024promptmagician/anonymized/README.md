# Prompt Space Explorer

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json` ("System X"): write a prompt, retrieve similar
prompts from a prompt database, generate a set of images for prompt variants, lay them out on a similarity map with
labelled clusters, explore the map (zoom, keyword highlight, criteria search, image details), select images to get keyword
recommendations, and refine the prompt for the next round.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. There's no API key; every model step runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment.

```bash
npm install
npm run dev          # server on :3001 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
```

Environment: `MODEL_1` / `MODEL_2` (model alias per role, default `haiku`), `MODEL_CONCURRENCY` (default 4),
`CLAUDE_BIN`, `PORT`.

`npm test` runs the tool-step unit tests, and `npm run typecheck` runs the type checker.

## Design → code

The provider boundary is `callModel()` in `server/model.ts`. Model roles and their prompts are in `server/models.ts`.
Tool steps live in `src/shared/tools.ts`, and the representation types are in `src/shared/types.ts`.

| process | transformation | code |
| --- | --- | --- |
| 1 | `[tool select]` r1+r2+r3 → r4* | `selectRequests` (`src/shared/tools.ts`), called in `server/pipeline.ts` |
| 1 | `[model_1 generate]~` → r5* | `generateImage` (`server/models.ts`), with SVG validation in `sanitizeSvg` |
| 1 | `[model_2 translate]` → r6 + r7* | `embed` (`server/models.ts`) |
| 1 | `[tool match]` → r8* | `matchRelevance` |
| 1 | `[model_2 translate]` → r9* + r10* | `embed` (image vectors come from the content cache) |
| 1 | `[tool compose]` → r11* | `combineVectors` |
| 1 | `[tool translate]` → r12 | `projectPCA` |
| 1 | `[tool assign]` → r13 | `clusterHierarchy` |
| 1 | `[tool extract]` → r14* + r15* | `extractKeywords` |
| 1 | `[tool match]` → r16* + r17 | `labelClusters` |
| 1 | `[tool compose]` → r18 | `src/components/ImageMap.tsx` |
| 1 | `[human select]` → r19* | brush in Select mode (`ImageMap.tsx`) |
| 1 | `[tool compose]` → r20 + r21* + r22 + r23 | `summarizeSelection` + `src/components/SelectionPanel.tsx` |
| 1 | `[human select]` → r24* | click rows in "Recommended keywords" (`SelectionPanel.tsx`) |
| 1 | `[human modify]` → r1+r2+r3 (loop) | `PromptPanel.tsx`: "Add to prompt", settings, editable database, then "Generate again". Earlier rounds stay listed under Rounds |
| 2 | `[human specify]` → r25* | `CriteriaPanel.tsx` textarea |
| 2 | `[tool compose]` → r26* | `composeCriteria` (`POST /api/criteria`) |
| 2 | `[model_2 translate]` → r27* | `embed` (`POST /api/criteria`) |
| 2 | `[tool evaluate]` → r28* | `evaluateCriteria` |
| 2 | `[tool translate]` → r29 | `histogram` + histogram SVG in `CriteriaPanel.tsx` |
| 2 | `[human select]` → r30 | drag on the histogram |
| 2 | `[tool select]` → r31* | `selectByRange` |
| 2 | `[tool modify]` → r18_2 | map highlight (`setHighlight`) |
| 2 | `[human specify]` → r25* (loop) | edit the criteria, then "Update criteria" |
| 3 | `[human select]` → r19* | "Select highlighted" (`CriteriaPanel.tsx`) or brush |
| 3 | `[tool compose]` → r20…r23 | same as process 1 |
| 4 | `[human select]` → r32 | brush in Zoom mode (`ImageMap.tsx`) |
| 4 | `[tool modify]` → r18_3 | viewport plus a finer cluster cut (`cutTree`) |
| 5 | `[human select]` → r33 | click a cluster keyword on the map or a keyword chip in the detail view |
| 5 | `[tool match]` → r34* | `matchKeyword` |
| 5 | `[tool modify]` → r18_4 | map highlight |
| 6 | `[human select]` → r35 | click an image |
| 6 | `[tool extract]` → r36 | `extractImageDetail` |
| 6 | `[tool translate]` → r37 | `src/components/ImageDetail.tsx` |
| 7 | `[human select]` → r38* | click keyword rows in the "Keyword × image" matrix |
| 7 | `[tool match]` → r39* | `matchKeywordCells` |
| 7 | `[tool modify]` → r20_2 | highlighted matrix columns and cells |
| 8 | `[human select]` r5* → r40 | "Keep this image" in the detail view → Kept tray (`Favorites.tsx`, SVG download) |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
