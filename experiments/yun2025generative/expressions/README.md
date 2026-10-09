# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from the Human-AI grammar design in `design.json`. It has two parts:

- **Knowledge space**: pages of a team wiki. The app summarizes the pages, answers questions with source links, builds insight whiteboards of sticky notes (an automatic one, or a focused one from pages and focus areas you pick), and answers follow-up questions about a whiteboard.
- **App reviews**: fetches dated App Store reviews for an app (or takes a CSV/JSON upload or the sample data). It clusters the reviews into pain points, or into categories you name, and shows counts per month as a sheet (with CSV download) and a chart.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
npm run typecheck
npm test
```

Click **Load sample space** and **Load sample reviews** to try it without your own data.

### Configuration (env)

| var | default | meaning |
|---|---|---|
| `MODEL_PROVIDER` | `claude-cli` | provider behind `callModel()` |
| `MODEL_1` / `MODEL_2` | `sonnet` / `haiku` | CLI model alias for model_1 (generation) and model_2 (embedding translation) |
| `EMBED_PROVIDER` | `claude-concepts` | `local` = hashed term vectors only, with no model calls |
| `MODEL_CONCURRENCY` | 4 | parallel CLI calls |
| `CATEGORY_THRESHOLD` | 0.2 | minimum similarity for assigning a review chunk to a target category (process 8) |
| `DATA_DIR` | `./data` | JSON persistence |

## Design → code

All model calls go through `server/model/provider.ts` (`callModel` for model_1, `embed` for model_2). Each call runs `claude -p --output-format json --json-schema …`, with `CLAUDECODE` removed from its environment.

| # | step | code |
|---|---|---|
| 1 | `[model_1 compose]~` → page_summaries | `summarizePages()` `server/space/summaries.ts`; sidebar "Summarize pages" and the page's "Regenerate" button |
| 2 | `[model_2 translate]` → query_vector | `embed([question])` in `answerQuestion()` `server/space/qa.ts` |
| 2 | `[tool_1 match]` → retrieved_chunks | `topK()` `server/lib/vector.ts` |
| 2 | `[model_1 generate]~` → answer + source_links | `answerQuestion()` (`QA_PROMPT`, citation validation); UI `web/src/space/AskPanel.tsx` |
| 3 | `[model_2 translate]` → page_vectors | `ensureSpaceIndex()` `server/space/store.ts` |
| 3 | `[tool_1 match]` → topic_chunks | `kmeans()` + nearest-to-centroid in `generateInsights()` `server/space/insights.ts` |
| 3 | `[model_1 generate]~` → topics | `TOPICS_PROMPT` in `generateInsights()` |
| 3 | `[tool_1 match]` → supporting_chunks | `matchByTerms()` `server/space/insights.ts` |
| 3,4 | `[model_1 compose]~` → sticky_notes + topic_summary | `composeBoard()` `server/space/board.ts` |
| 3,4 | `[tool_2 translate]` → insights_whiteboard | `layoutBoard()` `server/space/board.ts`; rendered and draggable in `web/src/space/Whiteboard.tsx` |
| 4 | `[human select]` → selected_pages | page checkboxes in `SpaceView.tsx` and `BoardsPanel.tsx` |
| 4 | `[human specify]` → focus_areas | focus-area editor in `BoardsPanel.tsx` |
| 4 | `[tool_1 match]` → focused_chunks | `generateFocusedBoard()` `server/space/focus.ts` |
| 5 | `[model_1 generate]~` → followup_answer | `answerFollowup()` `server/space/followup.ts`; `FollowUps` in `BoardsPanel.tsx` |
| 6 | `[tool_5 execute]` → dated_reviews | `fetchReviews()` `server/reviews/fetch.ts` (App Store RSS); `importReviews()` for uploads and the sample |
| 7,8 | `[tool_3 decompose]` → review_chunks + review_metadata | `decomposeReviews()` `server/reviews/pipeline.ts` |
| 7,8 | `[model_2 translate]` → review_vectors | `embed()` |
| 7 | `[tool_3 assign]` → cluster_labels | `kmeans()` |
| 8 | `[tool_3 assign]` → cluster_labels_2 | nearest target-category vector above `CATEGORY_THRESHOLD`, in `focusedPainPoints()` |
| 7,8 | `[tool_1 match]` → representative_chunks | `representatives()` |
| 7 | `[model_1 generate]~` → pain_points | `PAIN_POINTS_PROMPT` in `discoverPainPoints()` |
| 8 | `[human specify]` → target_categories | categories textarea in `web/src/reviews/ReviewsView.tsx` |
| 8 | `[model_1 compose]~` → focused_pain_points | `FOCUSED_PROMPT` in `focusedPainPoints()` |
| 7,8 | `[tool_3 compose]` → counts | `countByMonth()` |
| 7,8 | `[tool_4 translate]` → sheet + chart | `toCsv()` (`/api/reviews/analyses/:id/sheet.csv`); `Sheet` and `BarChart` in `web/src/reviews/AnalysisView.tsx` |
