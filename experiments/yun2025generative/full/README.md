# System X — AI synthesis workspace

![Screenshot of the rebuilt app](screenshot.webp)

A workspace for exploring and synthesizing unstructured documents: per-document AI summaries, conversational Q&A with source links, automatic and guided thematic whiteboards (with follow-up Q&A), App Store review import, and automatic and guided pain-point trackers with a spreadsheet and trend chart. It is built from the grammar design in `design.json`.

## Run

Requirements: Node 20+, and the [Claude Code CLI](https://claude.com/claude-code) installed and logged in (`claude` on PATH). The language model runs through it, so no API key is needed.

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # serves the built UI from http://localhost:3001
npm test             # unit tests for the deterministic tools
npm run typecheck
```

The first start downloads the embedding model (`Xenova/all-MiniLM-L6-v2`, ~23 MB) into `.cache/`. If that download fails, the app falls back to hashed bag-of-words embeddings (`SYSTEMX_EMBED=hash` forces the fallback).

Environment variables: `PORT` (3001), `SYSTEMX_MODEL` (Claude CLI model alias, default `sonnet`), `SYSTEMX_MODEL_PARALLEL` (3), `SYSTEMX_MODEL_TIMEOUT_MS`, `SYSTEMX_EMBED`, `SYSTEMX_EMBED_MODEL`, `SYSTEMX_DB` (`data/db.json`).

To try it, open the **Documents** tab and click **Add sample interviews**. For reviews, import an app on **Pain points** (e.g. `Duolingo` or an App Store URL).

## Actors

| Design actor | Implementation |
| --- | --- |
| model_1 (language model) | `server/model.ts` → `callModel()`: `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. This is the only place to change to swap providers. |
| model_2 (embedding model) | `server/embed.ts` → `embed()` (all-MiniLM-L6-v2 via `@huggingface/transformers`, falling back to hashed embeddings) |
| tool_1 (vector search + storage) | `server/store.ts` (JSON store), `server/vectorSearch.ts` |
| tool_2 (whiteboard library) | `@xyflow/react`, `web/src/components/Whiteboard.tsx`; layout in `applyWhiteboard()` |
| tool_3 (clustering / processing) | `server/processing.ts` |
| tool_4 (spreadsheet interface) | `web/src/components/Sheet.tsx` + recharts chart in `PainPointsView.tsx` |
| tool_5 (app store retrieval) | `server/appstore.ts` (iTunes search/lookup + customer-reviews RSS) |

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Summarize Source Pages | model_1 compose | `summarizePage()` in `server/processes/p1_summarize.ts`, triggered by `addPages()` |
| 2 Conversational Q&A | model_2 translate | `embed([question])` in `p2_qa.ts` |
| | tool_1 match | `topK(chunks, queryVector, 5)` |
| | model_1 generate | `answerQuestion()` (op `p2.generate`) → answer + `source_links` |
| 3 Automatic User Insights | model_2 translate | chunk vectors from `ingestPage()` / `ensurePageVectors()` |
| | tool_1 match | `mmrRepresentative()` → topic_chunks |
| | model_1 generate | `discoverTopics()`, looped over batches to update the 3 topics |
| | tool_1 match | `topK` per topic → supporting_chunks |
| | model_1 compose | `composeInsights()` (op `p3.compose`) |
| | tool_2 translate | `applyWhiteboard()` + `Whiteboard.tsx` |
| 4 Guided User Insights | human select | document checkboxes in `InsightsView.tsx` |
| | human specify | focus-area `ListEditor` in `InsightsView.tsx` |
| | tool_1 match | `topK` per focus area within selected pages (`p4_guided_insights.ts`) |
| | model_1 compose | `composeInsights()` (op `p4.compose`) |
| | tool_2 translate | `applyWhiteboard()` + `Whiteboard.tsx` |
| 5 Q&A on Generated Insights | model_1 generate | `answerFollowup()` in `p5_followup.ts`; the "Ask about these insights" box on each whiteboard |
| 6 Import App Reviews | tool_5 execute | `fetchAppReviews()` via `startImport()` in `p6_import_reviews.ts` |
| 7 Automatic Pain Point Tracking | tool_3 decompose | `chunkReviews()` |
| | model_2 translate | `embed(chunks)` |
| | tool_3 assign | `kmeans()` (k from `chooseK()`) |
| | tool_1 match | `representativesByCluster()` |
| | model_1 generate | `identifyPainPoints()` (op `p7.generate`) |
| | tool_3 compose | `countByPeriod()` |
| | tool_4 translate | `Sheet.tsx` + `LineChart` in `TrackerCard` |
| 8 Guided Pain Point Tracking | human specify | category `ListEditor` in `PainPointsView.tsx` |
| | tool_3 decompose … assign, tool_1 match | same as process 7 |
| | model_1 compose | `focusPainPoints()` (op `p8.compose`) |
| | tool_3 compose | `countByPeriod()` per specified category |
| | tool_4 translate | `Sheet.tsx` + chart |

`PLAN.md` holds the plan and representation table. `NOTES.md` lists the decisions the design left open.
