# PLAN — System X

The design (`design.json`) has no goal, description, representation descriptions, references or images.
It has 8 processes in two families that share no state:

* **Space** (processes 1–5): a collection of knowledge-base pages (`space_pages`) that gets per-page summaries,
  retrieval-augmented Q&A with source links, an automatically generated insights whiteboard of sticky notes,
  a focused whiteboard driven by user-selected pages and focus areas, and follow-up questions about a whiteboard.
* **Reviews** (processes 6–8): app reviews are fetched for an app, chunked, embedded, clustered, labelled as pain points,
  counted over time, and exported as a spreadsheet + chart; a focused variant uses user-defined target categories.

Plan auto-confirmed (experiment instructions): recommended defaults below are taken.

## Stack (empty repo → minimal stack)

* Backend: Node 20 + Express + TypeScript (run via `tsx`), JSON-file persistence in `data/`.
* Frontend: React 18 + Vite + TypeScript, no UI library; hand-written SVG chart.
* Model provider: one function `callModel()` in `server/model/provider.ts` that shells out to
  `claude -p --output-format json` (CLAUDECODE removed from env), with `--json-schema` for structured outputs.
* `model_1` (generative LLM) = Claude CLI with role-specific prompts. `model_2` (embedding / translate) = `embed()` in the same
  provider module; it calls the Claude CLI to translate each text into a set of weighted semantic concept terms, which are
  hashed into a fixed 512-d L2-normalised vector (combined with the text's own terms). Provider swap: `MODEL_PROVIDER`/`EMBED_PROVIDER` env.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| space_pages | `SpacePage[]` {id,title,body,updatedAt} | knowledge-base pages (imported .md/.txt/.html, pasted, or sample) | server/space/store.ts, shared/types.ts |
| page_summaries | `PageSummary[]` {pageId,summary} | 2–4 sentence summary per page | server/space/summaries.ts |
| question | string | user's question about the space | web/src/space/AskPanel.tsx |
| query_vector | `number[]` | embedding of question | server/space/qa.ts |
| retrieved_chunks | `Chunk[]` | top-k page chunks | server/space/qa.ts |
| answer | string | grounded answer w/ [n] citations | server/space/qa.ts |
| source_links | `SourceLink[]` {pageId,title,chunkId,snippet} | links to the cited pages | server/space/qa.ts |
| page_vectors | `number[][]` | chunk embeddings for all pages | server/space/index.ts |
| topic_chunks | `Chunk[]` | central chunks of k-means clusters | server/space/insights.ts |
| topics | `string[]` | topic labels | server/space/insights.ts |
| supporting_chunks | `Chunk[]` per topic | chunks matched to each topic | server/space/insights.ts |
| sticky_notes | `StickyNote[]` {id,topic,text,pageIds} | insight notes | server/space/insights.ts |
| topic_summary | string | overall summary of the board | server/space/insights.ts |
| insights_whiteboard | `Whiteboard` {notes with x,y,color, groups, summary} | spatial board | server/space/layout.ts, web/src/space/Whiteboard.tsx |
| selected_pages | `string[]` page ids | human selection of pages | web/src/space/FocusPanel.tsx |
| focus_areas | `string[]` | human-entered focus areas | web/src/space/FocusPanel.tsx |
| focused_chunks | `Chunk[]` per focus area | chunks from selected pages matched to focus areas | server/space/focus.ts |
| followup_question / followup_answer | string | question about a board + answer | server/space/followup.ts |
| app_target | {appId or name, country, pages} | which app to fetch reviews for | web/src/reviews/FetchPanel.tsx |
| dated_reviews | `Review[]` {id,date,rating,title,text,author,version} | fetched reviews | server/reviews/fetch.ts |
| review_chunks / review_metadata | `ReviewChunk[]` {id,text} + {chunkId,reviewId,date,rating} | sentence-level chunks + metadata | server/reviews/decompose.ts |
| review_vectors | `number[][]` | chunk embeddings | server/reviews/pipeline.ts |
| cluster_labels | `number[]` | k-means cluster / category per chunk | server/reviews/cluster.ts |
| representative_chunks | `ReviewChunk[]` per cluster | chunks closest to centroid | server/reviews/pipeline.ts |
| pain_points / focused_pain_points | `PainPoint[]` {cluster,label,description} | model-written pain points | server/reviews/pipeline.ts |
| target_categories | `string[]` | human-specified categories | web/src/reviews/FocusedPanel.tsx |
| pain_point_counts / focused_counts | `CountTable` rows=pain points, cols=months (distinct reviews) | server/reviews/counts.ts |
| pain_point_sheet / focused_sheet | CSV + table view | server/reviews/export.ts, web/src/reviews/Sheet.tsx |
| pain_point_chart / focused_chart | SVG chart (bars + monthly trend) | web/src/reviews/Chart.tsx |

## Transformations (process order)

| P | actor op | function / component |
|---|---|---|
| 1 | model_1 compose~ | `summarizePages()` server/space/summaries.ts — "Summarize pages" button |
| 2 | model_2 translate | `embed([question])` in `answerQuestion()` server/space/qa.ts |
| 2 | tool_1 match | `topK()` server/lib/vector.ts |
| 2 | model_1 generate~ | `answerQuestion()` prompt `QA_PROMPT`; validates citations ⊆ retrieved chunks |
| 3 | model_2 translate | `ensureSpaceIndex()` server/space/index.ts |
| 3 | tool_1 match | `kmeans()` + nearest-to-centroid in `generateInsights()` |
| 3 | model_1 generate~ | `TOPICS_PROMPT` → topics |
| 3 | tool_1 match | `matchByTerms()` topic text → chunks (hashed term vector, no model) |
| 3 | model_1 compose~ | `composeBoard()` server/space/board.ts → sticky notes + topic summary |
| 3 | tool_2 translate | `layoutBoard()` server/space/layout.ts |
| 4 | human select | page checkboxes in FocusPanel |
| 4 | human specify | focus-area list editor in FocusPanel |
| 4 | tool_1 match | `matchByTerms()` restricted to selected pages |
| 4 | model_1 compose~ / tool_2 translate | `composeBoard()` / `layoutBoard()` |
| 5 | model_1 generate~ | `answerFollowup()` server/space/followup.ts, context = whiteboard notes + summary |
| 6 | tool_5 execute | `fetchReviews()` Apple App Store public RSS reviews feed; plus CSV/JSON upload and sample data |
| 7 | tool_3 decompose | `decomposeReviews()` |
| 7 | model_2 translate | `embed()` |
| 7 | tool_3 assign | `kmeans()` (k chosen by user, default 8) |
| 7 | tool_1 match | `representatives()` |
| 7 | model_1 generate~ | `PAIN_POINTS_PROMPT` |
| 7 | tool_3 compose | `countByMonth()` |
| 7 | tool_4 translate | `toCsv()` + chart render |
| 8 | human specify | categories editor |
| 8 | decompose/translate/assign/match | same functions; assign = nearest category vector (with "Other" threshold) |
| 8 | model_1 compose~ | `FOCUSED_PROMPT` |
| 8 | tool_3 compose / tool_4 translate | same as 7 |

## Open choices (defaults taken)

* Layout: one app with two top tabs, "Space" and "App reviews"; Space tab has sub-views Pages / Ask / Insights / Focused board.
* Persistence: JSON files in `data/`; whiteboards keep all versions (list of boards), so auto board (v1) and focused boards (v2) coexist.
* `~` handling: spinners while the CLI runs, regenerate buttons, schema-validated JSON outputs, cited-source validation.
* Images: none in the design.
