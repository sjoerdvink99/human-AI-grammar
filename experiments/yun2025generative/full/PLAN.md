# PLAN — System X

Design: `design.json` (8 processes, no references, no images). The repository was empty, so a minimal stack is proposed and (per the experiment instructions) taken as default without waiting.

## Stack (default taken)

- **Backend**: Node 20 + Express + TypeScript (run with `tsx`), JSON-file persistence in `data/db.json`.
- **Frontend**: Vite + React 18 + TypeScript.
- **model_1 (language model)**: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset), behind `callModel()` in `server/model.ts`.
- **model_2 (embedding model)**: `@huggingface/transformers` running `Xenova/all-MiniLM-L6-v2` locally, behind `embed()` in `server/embed.ts`; falls back to a hashed TF-IDF embedding if the model cannot be downloaded.
- **tool_1 (vector search and data storage)**: `server/store.ts` (JSON store) + `server/vectorSearch.ts` (cosine top-k, MMR).
- **tool_2 (whiteboard library)**: `@xyflow/react` (pan/zoom canvas, draggable sticky-note nodes inside theme group nodes).
- **tool_3 (clustering / data processing)**: `server/processing.ts` (chunking, k-means, counting by month).
- **tool_4 (spreadsheet interface)**: spreadsheet-style grid component (`web/src/components/Sheet.tsx`) + `recharts` line chart.
- **tool_5 (app store review retrieval)**: `server/appstore.ts` using Apple's public iTunes search API and customer-reviews RSS JSON feed.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| space_pages | `Page[]` (title, text, chunks) | documents added to a space | server/types.ts |
| page_summaries | `Page.summary: string` | generated summary per page | server/types.ts |
| question | `string` | user question | web ChatWidget |
| query_vector | `number[]` | question embedding | server/processes/p2_qa.ts |
| retrieved_chunks | `Chunk[]` (top 5) | relevant chunks | p2_qa.ts |
| answer | `ChatMessage.answer: string` | generated answer | types.ts |
| source_links | `SourceLink[]` {pageId, pageTitle, chunkId, excerpt} | links to sources | types.ts |
| page_vectors | `Chunk.vector` | chunk embeddings | types.ts |
| topic_chunks | `Chunk[]` | representative chunks (MMR) | p3_insights.ts |
| topics | `string[]` (3) | main themes | InsightsWidget.topics |
| supporting_chunks | `Record<topic, Chunk[]>` | passages per theme | p3_insights.ts |
| sticky_notes | `StickyNote[]` {theme, text, sourcePageId, sourceExcerpt, x, y} | insight notes | types.ts |
| topic_summary | `string` | higher-level synthesis | InsightsWidget.topicSummary |
| insights_whiteboard | `InsightsWidget` rendered with xyflow | whiteboard | web Whiteboard.tsx |
| selected_pages | `string[]` page ids | selection | InsightsWidget.selectedPageIds |
| focus_areas | `string[]` | areas of interest | InsightsWidget.focusAreas |
| focused_chunks | `Record<area, Chunk[]>` | passages per area | p4 |
| followup_question / followup_answer | `ChatMessage` on the insights widget | follow-up Q&A | types.ts |
| app_target | `{query, country, pages}` | app to import | ReviewSet.appTarget |
| dated_reviews | `Review[]` {title, text, rating, date, author} | imported reviews | types.ts |
| review_chunks / review_metadata | `ReviewChunk[]` {text} + {reviewId, rating, date} | sentence chunks + metadata | processing.ts |
| review_vectors | `number[][]` | embeddings | p7 |
| cluster_labels | `number[]` | k-means cluster per chunk | processing.ts |
| representative_chunks | `Record<cluster, ReviewChunk[]>` | nearest to centroid | vectorSearch.ts |
| pain_points / focused_pain_points | `PainPoint[]` {name, description, clusters} | identified issues | types.ts |
| pain_point_counts / focused_counts | `CountTable` {periods, columns, rows} | counts by month | processing.ts |
| pain_point_sheet / focused_sheet | Sheet grid | spreadsheet | Sheet.tsx |
| pain_point_chart / focused_chart | recharts LineChart | trends | PainPointWidget.tsx |
| target_categories | `string[]` | user categories | PainPointWidget.targetCategories |

## Transformations

| process | actor op | implementation |
| --- | --- | --- |
| 1 | model_1 compose | `summarizePage()` in server/processes/p1_summarize.ts, triggered when pages are added |
| 2 | model_2 translate | `embed([question])` in p2_qa.ts |
| 2 | tool_1 match | `topK(chunks, vector, 5)` vectorSearch.ts |
| 2 | model_1 generate | `answerQuestion()` prompt with chunks + history, JSON {answer, sources} |
| 3 | model_2 translate | page chunk vectors (`embedPage()` in p1 at ingestion, reused) |
| 3 | tool_1 match | `mmrRepresentative()` vectorSearch.ts |
| 3 | model_1 generate | `discoverTopics()` iterates batches, updating 3 topics |
| 3 | tool_1 match | `topK` per topic (topic text embedded inside search) |
| 3 | model_1 compose | `composeInsights()` sticky notes + summary JSON |
| 3 | tool_2 translate | `layoutWhiteboard()` server + Whiteboard.tsx (xyflow) |
| 4 | human select | page checkboxes in GuidedInsightsForm |
| 4 | human specify | focus-area list editor |
| 4 | tool_1 match | `topK` per focus area within selected pages |
| 4 | model_1 compose | `composeInsights()` with focus areas as themes |
| 4 | tool_2 translate | same whiteboard |
| 5 | model_1 generate | `answerFollowup()` with sticky notes + summary |
| 6 | tool_5 execute | `fetchAppReviews()` appstore.ts |
| 7 | tool_3 decompose | `chunkReviews()` |
| 7 | model_2 translate | `embed()` |
| 7 | tool_3 assign | `kmeans()` |
| 7 | tool_1 match | `representativesByCluster()` |
| 7 | model_1 generate | `identifyPainPoints()` |
| 7 | tool_3 compose | `countByPeriod()` |
| 7 | tool_4 translate | Sheet.tsx + chart |
| 8 | human specify | categories list editor |
| 8 | tool_3 decompose … tool_4 translate | same pipeline, `focusPainPoints()` prompt with categories |

## Open choices and defaults taken

- Persistence: JSON file (single user, local).
- Long model steps run as background jobs; widgets show `running` status and the UI polls.
- Layout: left sidebar for spaces + documents + review sets; main area with tabs Documents / Ask / Insights / Pain points; widgets in a 1- or 2-column grid for comparison.
- Note on design gaps: process 8 drops `cluster_labels_2` after matching; counting still needs chunk-to-cluster membership, so membership is carried in `review_metadata` (not a new step).
