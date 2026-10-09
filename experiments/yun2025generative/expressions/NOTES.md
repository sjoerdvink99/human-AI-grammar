# NOTES — decisions the design did not determine

The design gives only the eight expressions. Its name, goal, description, representation descriptions, references and images are all empty. Everything below was my choice.

## Overall interpretation
- **Two applications in one.** Processes 1–5 work on `space_pages`, and 6–8 work on `dated_reviews`. They share no state, so the app has two top-level tabs: "Knowledge space" and "App reviews".
- **What `space_pages` is.** I read it as the pages of a team wiki / knowledge-base "space" (Markdown or plain-text pages, each with a title and body).
- **What `app_target` and `tool_5 execute` mean.** I read them as "fetch the store reviews of a mobile app". I implemented this against Apple's public App Store customer-reviews RSS JSON feed, plus the iTunes Search API to resolve an app name to an id. I added CSV/JSON upload and a bundled sample dataset so the pipeline works offline. Uploads and the sample are alternative ways into `dated_reviews`; they are not extra design steps.
- **Triggers.** The design has no descriptions, so every process is started by the user with a button. Process 1 runs on the "Summarize pages" button, and only for pages whose body changed. Processes 3 and 4 have their own buttons, and process 5 has an input under each whiteboard. Nothing runs automatically on import.
- **Process 5 scope.** The design names `insights_whiteboard_1`, the automatic board. Since process 4 and process 5 both "work with insights_whiteboard", follow-up questions are allowed on focused boards too.

## Model steps
- **One swap point.** `server/model/provider.ts`:
  - `callModel()` handles all model_1 steps. It runs `claude -p --output-format json --model <alias> --tools "" --no-session-persistence --system-prompt … --json-schema …`, sends the prompt on stdin, removes `CLAUDECODE` from the environment, and uses cwd `/tmp`. It reads the result from `structured_output`. There is one retry, a concurrency limit of 4, and a 240 s timeout.
  - model_1 uses `sonnet` and model_2 uses `haiku`. I picked these for latency.
- **model_2 translate (embeddings).** The Claude CLI has no embedding endpoint. To keep "every model step via the CLI", `embed()` works like this:
  - Claude (haiku) translates each text into 8–15 concept terms. Texts are sent in batches of 30, and results are cached by text hash in `data/embed-cache.json`.
  - The vector is a 512-d signed feature hash of the text's own unigrams and bigrams plus the concept terms, L2-normalised.
  - `EMBED_PROVIDER=local` turns off the model part.
  - This is a substitute for a real embedding model and the biggest departure from what the design probably intended.
- **Prompts.** These are in the code: `SUMMARY_PROMPT`, `QA_PROMPT`, `TOPICS_PROMPT`, `COMPOSE_PROMPT` (shared by processes 3 and 4), `FOLLOWUP_PROMPT`, `PAIN_POINTS_PROMPT`, `FOCUSED_PROMPT`, `CONCEPT_SYSTEM`. All of them return schema-constrained JSON.
- **Validation of generative output (`~`):**
  - Q&A: citations are kept only if they point at retrieved chunks, and answers without any are flagged "not grounded".
  - Sticky notes: a note is snapped onto one of the given topics, or dropped if it fits none. Source numbers are mapped to page ids.
  - Pain-point items: at least half of the clusters or categories must be covered; missing ones fall back to "Cluster n" or the category name.
  - Summaries: must not be empty.
- **Regeneration.** Summaries (per page or all), Q&A ("Regenerate") and boards (generate again; earlier boards are kept in a list) can all be regenerated. Analyses are also kept as a list per dataset.

## Tool steps (deterministic)
- **Chunking (space).** Paragraph-based, about 60–160 words per passage.
- **Chunking (reviews, `tool_3 decompose`).** Sentences are merged until a piece has at least 5 words, and the title is prepended to the first piece. Metadata is review id, date, month and rating. The cap is 2000 chunks.
- **Process 3, first `tool_1 match`.** k-means over the chunk vectors with k = clamp(ceil(n/2), 3, 6). The 3 chunks nearest each centroid become `topic_chunks`.
- **`tool_1 match` against topics and focus areas.** There is no model step in the design here, so a topic or focus area is turned into a hashed term vector (no model) and compared with the chunk vectors. Top 5 are kept.
- **`tool_3 assign`.**
  - Process 7: k-means with k-means++ seeding and a fixed seed. k is set by the user (default 8, max 20).
  - Process 8: each chunk goes to the nearest target-category vector. The categories are embedded in the same model_2 step. Chunks below a cosine of 0.2 go to "Other", which is not shown as a row. I tuned this value on the sample data: 0.12 was too loose.
- **`tool_3 compose`.** A pain point × month (YYYY-MM) table. Counts are **distinct reviews**, so one review can count for several pain points. It also has a total and an average rating.
- **`tool_4 translate`.**
  - The sheet is an on-screen table with sequential-blue heat cells, plus a CSV download.
  - The chart is a single-series horizontal bar chart of totals, with hover details by month.
  - I chose not to add a multi-series line chart, to avoid a categorical palette for up to 20 series.
- **`tool_2 translate` (whiteboard layout).** Topic frames are laid out in rows of 3, with 2 note columns per frame. Notes are 180×130 and pastel-coloured per topic, with a summary box on top.

## UI / interaction
- **Stack.** React + Vite + TypeScript front end, Express + TypeScript back end (run with tsx). No UI or chart library: the CSS and SVG are hand-written.
- **Persistence.** JSON files in `data/`.
- **Layout.** A left sidebar holds the page list (title + 2-line summary preview + selection checkbox) or the review datasets. The main area has sub-tabs: Page / Ask the space / Insight whiteboards.
- **`human select` (selected_pages).** Checkboxes on the page list itself, mirrored in the focused-board card.
- **`human specify`.**
  - Focus areas are a growing list of inputs; Enter adds a new one.
  - Target categories are a textarea, one per line or comma-separated (max 12).
- **Whiteboard.** Notes can be dragged, and positions are saved to the server. There is zoom (40–150%) and a dotted canvas. Each note shows its source page titles.
- **Progress for long steps.** Model and tool steps run as background jobs that the UI polls every second. The latest progress line is shown with a spinner, and errors are shown inline.
- **Pages.** You can create, edit and delete them, or import .md / .txt / .html (HTML is stripped to text). A sample space of 7 fictional engineering-team pages is bundled.
- **Sample reviews.** 143 synthetic reviews for a fictional to-do app, "TaskFlow", generated by `scripts/make-sample-reviews.ts` with fixed seeds and month-varying themes.
- **Theme.** Light only; dark mode is not implemented.

## Verification done
- `npm run typecheck`, `npm run build` and `npm test` (7 unit tests of the tool steps) all pass.
- I ran every process end to end against the live server with real CLI calls:
  - processes 1–5 on the sample space;
  - process 6 on a real App Store app (100 reviews);
  - processes 7 and 8 on both the sample and the fetched data.
- I took headless-browser screenshots of the main views; there were no console errors.

## Did the design remind me of a published system?
I did not recognise a specific published research system from the expressions. The vocabulary did suggest some products:
- **"space" + "pages".** This is Atlassian Confluence terminology. Summaries, Q&A with source links, and whiteboards of sticky notes resemble Confluence's AI features and Confluence/Miro-style whiteboards.
- **The review half.** Clustering app-store reviews into pain points over time looks like the many app-review-mining tools and papers in general. I don't know one specific paper that combines both halves.

Choices that came from this background knowledge rather than from the design:
- calling the first half a "Knowledge space", and writing team-wiki sample pages (onboarding, postmortem, roadmap, retro);
- topic frames with coloured sticky notes and a summary box on the whiteboard;
- using the Apple App Store RSS feed as the concrete `tool_5 execute`, with monthly counts as the time axis for "dated" reviews;
- sentence-level chunking of reviews, so that one review can carry several pain points.
