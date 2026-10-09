# System X — graph pattern search

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of the Human-AI grammar design in `design.json`: embed a collection of graphs,
pick a pattern by brushing part of one graph, find the graphs that contain it, align pattern nodes with their
matches, then inspect, filter or grow the pattern.

## Run

```bash
npm install
npm run build && npm start        # http://localhost:8787
# or, for development:
npm run dev                       # web on http://localhost:5173, API on :8787
npm run typecheck && npm test
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json --json-schema …`, started
with `CLAUDECODE` removed) through `server/llm.ts:callModel`. Optional env: `CLAUDE_MODEL` (e.g. `sonnet`),
`MODEL_TIMEOUT_MS`, `MODEL_CACHE=off`. Model results are cached in `.cache/`. Put a `Graph[]` JSON at
`data/collection.json` (or `POST /api/collection`) to use your own graphs.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[model_1 translate]` r1 → r2 graph embeddings | `server/models.ts:embedGraphs` (run at server start, `server/index.ts:runProcess1`) |
| 1 | `[model_2 translate]` r1 → r3 node embeddings | `server/models.ts:embedNodes` |
| 1 | `[tool translate]` r2 → r4 scatterplot | `shared/tools.ts:projectEmbeddings` (PCA) + `web/src/views/EmbeddingScatter.tsx` |
| 2 | `[human select]` r4 → r5 graph | click a dot in `EmbeddingScatter` |
| 2 | `[human select]` r5 → r6 region | drag a rectangle in `web/src/views/GraphBrush.tsx` |
| 2 | `[tool extract]` r5 + r6 → r7 query pattern | `shared/tools.ts:extractQuery` (called in `App.tsx:onBrush`) |
| 3 | `[model_1 match]` r7 + r1 + r2 → r8 matches | `server/models.ts:matchGraphs` via `POST /api/model1/match` (`App.tsx:search`) |
| 3 | `[model_2 match]` r7 + r8 + r3 → r9 node scores | `server/models.ts:matchNodes` via `POST /api/model2/match` |
| 3 | `[tool assign]` r9 → r10 alignment | `shared/tools.ts:assignAlignment` |
| 3 | `[tool translate]` → r11 gallery, r12 matrix | `views/MatchGallery.tsx`, `views/AlignmentMatrix.tsx` |
| 4 | `[human select]` r11 → r13 | click a gallery card |
| 4 | `[tool translate]` r7 + r13 + r10 → r14 | `views/MatchDetail.tsx` |
| 5 | `[human specify]` → r15 filter | form in `views/FilterPanel.tsx` |
| 5 | `[tool select]` r15 + r8 → r16 | `shared/tools.ts:filterMatches` |
| 5 | `[tool translate]` r16 → r17 | `MatchGallery` inside `FilterPanel` |
| 6 | `[human specify]` → r18 atom label | label buttons in `views/GrowPanel.tsx` |
| 6 | `[tool modify]` → r19_n grown query | `shared/tools.ts:growQuery` |
| 6 | `[model_1 match]` → r20 / r22 | `matchGraphs` (candidates = current results) |
| 6 | `[tool compose]` → r21 | `shared/tools.ts:composeResults`; loop and stop check in `GrowPanel.run` |
| 7 | `[model_2 match]` r19 + r21 + r3 → r23 | `matchNodes` (runs automatically when the P6 loop ends) |
| 7 | `[tool assign]` → r24 | `assignAlignment` |
| 7 | `[tool translate]` → r25 | `MatchGallery` inside `GrowPanel` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
Screenshots: `docs/screenshot-search.png`, `docs/screenshot-grow.png`.
