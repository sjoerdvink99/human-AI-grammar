# PLAN — System X

The design has no goal, no descriptions, and identifiers `r1`…`r33` without descriptions. The structure
(table → clean → two model "translations" to numeric vectors → two spatial layouts → tables/plots,
filtering, nearest-neighbour matching, query matching, brushing, export) reads as an
**embedding-space comparison explorer for a text dataset**. That is the inferred purpose; all
representation contents below are inferred and taken as defaults (no confirmation possible in this run).

## Stack (repository was empty)
- Node 20 + Express backend (`server/`), no-build vanilla JS + SVG frontend (`public/`).
- `papaparse` for CSV parsing. No database: one in-memory dataset per session, plus an on-disk cache of model vectors (`.cache/`).
- Model provider: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset) behind `callModel()` in `server/llm.js`.

## Representations
| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact tabular | uploaded CSV (or bundled sample) | public/app.js → server/index.js |
| r2 | artifact tabular | row subset: non-empty rows, capped at `MAX_ROWS` (60), deterministic sample | server/pipeline.js `tool1Select` |
| r3 | artifact tabular | extracted columns: `id`, `text` (auto-detected text column), up to 3 metadata columns | server/pipeline.js `tool2Extract` |
| r4 | artifact tabular | cleaned table: whitespace normalised, truncated to 500 chars, duplicates removed | server/pipeline.js `tool3Modify` |
| r5 | artifact numeric* | one vector per row from model_1 (10 "style/semantic" axes, 0–1) | server/embed.js `model1Translate` |
| r6 | artifact numeric* | one vector per row from model_2 (10 "topic" axes, 0–1) | server/embed.js `model2Translate` |
| r7 / r8 | artifact spatial* | 2-D PCA positions of r5 / r6 | server/pipeline.js `tool4Translate` |
| r9 | artifact tabular | points table: id, text, metadata, xA, yA, xB, yB | public/app.js `tool5TranslateOverview` |
| r10 | artifact visual | two linked scatter plots (Space A from r7, Space B from r8) | public/app.js `renderScatters` |
| r11 | artifact tabular | group summary: count + centroid in A and B per group of the group column | public/app.js `groupSummary` |
| r12 | instruction record | filter `{textContains, group, minA..}` → `{text, groupColumn, groupValue}` | public/index.html filter form |
| r13 | selection record* | ids of rows passing the filter | public/app.js `tool5SelectFilter` |
| r14/r15/r16 | table/visual/table | r9/r10/r11 restricted to r13 | public/app.js |
| r17 | selection record* | rows the user ticks in the points table (seeds) | public/app.js |
| r18 | instruction record | `{k, metric: "cosine"}` neighbour request | public/index.html neighbours form |
| r19 | artifact record* | neighbour records `{seed, neighbor, rankA, rankB}` | server/match.js `tool6Match` |
| r20 | evaluation numeric* | cosine similarity of each neighbour in A and B | server/match.js |
| r21 | artifact tabular | neighbour comparison table (in A, in B, both) | public/app.js `renderNeighbours` |
| r22 | artifact visual | scatters with seeds and neighbour links | public/app.js |
| r23 | instruction record | `{query, k}` free-text query | public/index.html query form |
| r24 | artifact numeric | model_1 vector of the query | server/embed.js `model1Translate` |
| r25/r26 | record* / evaluation numeric* | matched rows + similarity | server/match.js |
| r27 | artifact tabular | query results table | public/app.js |
| r28 | selection spatial* | brushed rectangle(s) on a scatter | public/app.js brush |
| r29 | selection record* | rows whose point lies in the rectangle | public/app.js `tool5MatchBrush` |
| r30/r31 | table/visual | brushed rows table + scatters with those rows highlighted in both spaces | public/app.js |
| r32 | selection record* | rows ticked in the neighbour table | public/app.js |
| r33 | artifact record* | exported JSON records (shown + downloadable) | public/app.js `tool7Translate` |

## Transformations
| process | step | implementation |
|---|---|---|
| 1 | tool_1 select, tool_2 extract, tool_3 modify | `server/pipeline.js` |
| 1 | model_1 translate, model_2 translate | `server/embed.js` → `server/llm.js callModel` (separate prompts + models: sonnet / haiku) |
| 1 | tool_4 translate | `server/pipeline.js pca2` |
| 2 | tool_5 translate / human specify / tool_5 select / tool_5 translate | `public/app.js` overview + filter form |
| 3 | human select / human specify / tool_6 match / tool_5 translate | table checkboxes, neighbour form, `POST /api/neighbors`, `renderNeighbours` |
| 4 | human specify / model_1 translate / tool_6 match / tool_5 translate | query form, `POST /api/query` |
| 5 | human select / tool_5 match / tool_5 translate | brush on scatter, `tool5MatchBrush`, brush panel |
| 6 | human select / tool_7 translate | neighbour-table checkboxes, export button |

Process 1 runs as a background job with stage-by-stage status polled by the UI (loading states for `~`-free but slow model steps).

## Open choices (defaults taken)
- Model provider: Claude Code CLI; model_1 = `sonnet`, model_2 = `haiku`.
- Persistence: in memory + vector cache on disk.
- Layout: single page, left sidebar of forms, main area with plots and tables.
- Images: none in the design.
