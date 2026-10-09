# System X — compare two model views of a text table

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Load a CSV, two model roles each score every row on a set of
axes (giving two vector spaces), both spaces are projected to 2-D, and you can filter, brush, find
nearest neighbours in both spaces side by side, search with a free-text query, and export neighbour pairs.

## Run

```bash
npm install
npm start          # http://localhost:3000
npm test
```

Requires the Claude Code CLI (`claude`) on `PATH`; it is called as `claude -p --output-format json` with
`CLAUDECODE` removed from the environment. Env vars: `PORT`, `MAX_ROWS` (default 60), `MODEL_1` (default
`sonnet`), `MODEL_2` (default `haiku`), `MODEL_TIMEOUT_MS`. Model vectors are cached in `.cache/`.

## Design → code

| process | transformation | code |
|---|---|---|
| 1 | `[tool_1 select]` r1 → r2 | `server/pipeline.js` `tool1Select` |
| 1 | `[tool_2 extract]` r2 → r3 | `server/pipeline.js` `tool2Extract` |
| 1 | `[tool_3 modify]` r3 → r4 | `server/pipeline.js` `tool3Modify` |
| 1 | `[model_1 translate]` r4 → r5 | `server/embed.js` `model1Translate` (via `server/llm.js` `callModel`) |
| 1 | `[model_2 translate]` r4 → r6 | `server/embed.js` `model2Translate` |
| 1 | `[tool_4 translate]` r5, r6 → r7, r8 | `server/pipeline.js` `pca2` / `tool4Translate` |
| 2 | `[tool_5 translate]` → r9, r10, r11 | `public/app.js` `pointsTable`, `renderScatterPair`, `groupSummary` (in `renderOverview`) |
| 2 | `[human specify]` → r12 | Filter form (`#filter-form`) |
| 2 | `[tool_5 select]` → r13 | `public/app.js` `tool5SelectFilter` |
| 2 | `[tool_5 translate]` → r14, r15, r16 | `renderOverview` with the filter active (tags switch to r14/r15/r16) |
| 3 | `[human select]` → r17 | row checkboxes / clicking points (`toggleSeed`) |
| 3 | `[human specify]` → r18 | Nearest-neighbours form (`#neighbour-form`) |
| 3 | `[tool_6 match]` → r19, r20 | `server/match.js` `tool6MatchNeighbours` (`POST /api/neighbors`) |
| 3 | `[tool_5 translate]` → r21, r22 | `public/app.js` `renderNeighbours` |
| 4 | `[human specify]` → r23 | Query form (`#query-form`) |
| 4 | `[model_1 translate]` → r24 | `model1Translate` in `POST /api/query` |
| 4 | `[tool_6 match]` → r25, r26 | `server/match.js` `tool6MatchQuery` |
| 4 | `[tool_5 translate]` → r27 | `public/app.js` `renderQuery` |
| 5 | `[human select]` → r28 | drag on a scatter (`attachBrush`; shift-drag adds rectangles) |
| 5 | `[tool_5 match]` → r29 | `public/app.js` `tool5MatchBrush` |
| 5 | `[tool_5 translate]` → r30, r31 | `renderBrushPanel` + scatter re-rendered with highlights |
| 6 | `[human select]` → r32 | neighbour-table checkboxes |
| 6 | `[tool_7 translate]` → r33 | `public/app.js` `tool7Translate` (Export button, JSON download) |

See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
