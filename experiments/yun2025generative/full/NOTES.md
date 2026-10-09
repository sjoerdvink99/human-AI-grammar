# NOTES — decisions the design did not determine

The design (`design.json`) fixes the processes, actors, representations and their connections. Everything below was my choice.

## Stack and libraries

| Decision | Choice |
| --- | --- |
| Overall stack | Node 20 + Express 5 backend (TypeScript via `tsx`), Vite + React 18 frontend, one `package.json` |
| model_1 provider | Local Claude Code CLI: `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`, prompt on stdin, `CLAUDECODE` removed from env, cwd = OS temp dir. Model alias `sonnet` by default (`SYSTEMX_MODEL`). All of it sits behind `callModel()` in `server/model.ts`. |
| Structured output | Each model op passes a JSON Schema (`--json-schema`). The result is read from `structured_output`, then validated in code; on failure there is one retry. |
| Model concurrency / timeouts | At most 3 parallel CLI processes, 240 s timeout |
| model_2 (embedding model) | `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, mean-pooled and normalized; falls back to a 512-dim hashed bag-of-words vector if the model can't load |
| tool_1 (vector search + storage) | In-memory cosine search over vectors persisted in a JSON file (`data/db.json`); no vector DB |
| tool_2 (whiteboard library) | `@xyflow/react`: theme groups are parent nodes and sticky notes are child nodes; pan, zoom, minimap, drag (positions persisted) |
| tool_3 (clustering / processing) | Hand-written k-means (k-means++ init, seeded, deterministic) and counting in `server/processing.ts` |
| tool_4 (spreadsheet library) | A custom spreadsheet-style grid (column letters, row numbers, cell selection, formula-bar display, heat shading, CSV export) instead of a third-party grid; trends drawn with `recharts` |
| tool_5 (app store) | Apple only: iTunes Search/Lookup API to resolve the app, customer-reviews RSS JSON feed (`sortby=mostrecent`, up to 10 pages × 50 reviews). No Google Play. |
| Persistence | Single JSON file with debounced atomic writes. Jobs still running at restart are marked `error: interrupted`. |
| Tests | `node:test` unit tests for the deterministic tools (chunking, k-means, counting, vector search) |

## Data formats

- **Space**: `{pages, chat, reviewSets, widgets}`. "Active space" is a sidebar selection; multiple spaces are supported.
- **Page chunks**: paragraph/sentence-aware chunks of about 700 characters; each chunk is embedded as `title + text`.
- **source_links**: `{pageId, pageTitle, chunkId, excerpt}`; clicking one opens the page with the passage highlighted.
- **Review chunks**: sentences from `title + text`, grouped to about 250 characters. Metadata is `{reviewId, rating, date, cluster}`.
- **Number of clusters**: `k = clamp(round(sqrt(n/3)), 2, 12)`.
- **Representatives**: the 6 chunks nearest each centroid (tool_1 match in processes 7/8). For process 3's "representative document content", MMR around the corpus centroid selects 24 chunks.
- **Counting**: each review counts at most once per pain point. The time bucket is chosen from the date span: day (≤45 days), ISO week (≤1 year), otherwise month. Empty buckets are filled with 0.
- **Process 8 counts**: one column per *specified category*; the specific issues the model finds are listed below the chart. Process 7 has one column per discovered pain point.
- **Cluster membership in process 8**: the design drops `cluster_labels_2` after tool_1 match, but counting needs chunk→cluster membership. It is carried inside `review_metadata` (`cluster` field) rather than adding a step.
- **Pain point ↔ cluster mapping**: the model returns cluster ids per pain point. Code enforces that each cluster maps to at most one pain point, discards unknown ids, and de-duplicates names.

## Model prompts (one per operation)

| Op | Prompt summary | Output schema |
| --- | --- | --- |
| p1.compose | Faithful 2–4 sentence overview + ≤5 key points of one document (truncated at 60k chars) | `{summary, keyPoints[]}` |
| p2.generate | Answer only from the 5 numbered excerpts plus the last 4 Q&A turns; cite with [n]; say so if unsupported | `{answer, sources: int[]}` (indices validated) |
| p3.generate | Identify 3 topics from a batch of representative excerpts; on later batches, *update* the current 3 topics. Called in batches of 12, which implements "discover and update". | `{topics[3]}` (exactly 3 distinct, validated) |
| p3.compose / p4.compose | Passages grouped by theme (p3) or focus area (p4). Write 3–6 sticky notes per group (≤25 words), each based on one passage from one document (the "user-specific" note), preferring different documents; add a 3–5 sentence synthesis. | `{notes[{group (enum), text, passage}], summary}`. Every group must get at least one note, or the call is retried. |
| p5.generate | Answer using only the serialized whiteboard (themes, notes with sources, synthesis) plus earlier follow-ups | `{answer}` |
| p7.generate | Product analyst: name the overarching pain points from cluster representatives (with size and average rating); merge similar clusters; skip praise | `{painPoints[{name, description, clusters[]}]}` |
| p8.compose | Same input plus the user's categories: name the specific issues (not praise) within each category | `{painPoints[{category (enum), name, description, clusters[]}]}` |

Topics and focus areas are embedded as search queries inside the tool_1 match step that follows them, in processes 3 and 4. I treated that as part of vector search rather than a separate model_2 step.

## Layout, styling and interaction

- **Layout**: a left sidebar holds spaces and model info. A header carries the space name (click to rename) and four tabs: **Documents**, **Ask**, **Insights**, **Pain points**.
- **Documents (P1)**: page cards in a responsive grid, each showing a summary, status badge, indexing state, "Open original", "Regenerate summary", and "Remove". Documents are added by text-file upload, paste, or the bundled sample (four fictional user interviews).
- **Ask (P2)**: chat bubbles with citation chips [n] and a "Sources" chip row; an expandable "All 5 retrieved passages" list lets you inspect retrieval. Enter sends; the conversation can be cleared.
- **Insights (P3/P4)**: two launch cards. *Automatic* is one button. *Guided* has (1) a document checklist (human select) and (2) a focus-area list editor (human specify). Each result is a widget with themes or focus areas as chips, the whiteboard, and a sticky-note inspector (source excerpt + open page). Below that come the synthesis, a "Supporting passages" expander, and the **follow-up Q&A box (P5)**.
- **P5 scope**: offered on both automatic and guided whiteboards. The design names `insights_whiteboard_1`, and its connections list says process 4 also works with `insights_whiteboard`.
- **Pain points (P6/P7/P8)**: three launch cards: Import reviews (app name/URL/id, country, pages), Automatic tracker, and Guided tracker (category list editor). Imported review sets expand to show stars, dates, and text.
- **Comparison**: every run creates a new widget. Widgets stack newest first, with a 1/2-column toggle for side-by-side comparison. "Regenerate" re-runs a widget with the same inputs as a *new* widget, so earlier results stay available to compare.
- **Generative states**: background jobs with progress text ("Discovering topics (12/24 passages)"), spinners and skeletons. The UI polls every 1.2 s while something runs and every 6 s otherwise. Errors appear inline on the widget.
- **Styling**: a neutral light theme with one blue accent and pastel sticky notes, one color per theme. The chart uses a fixed 12-color series palette; clicking a legend entry hides that series.
- **Limits**: up to 6 focus areas and 8 categories. The import pulls up to 500 reviews (the RSS feed's limit).

## Known limitations

- Apple's RSS feed returns only the ~500 most recent reviews. For very popular apps these can all fall within a day, so trends then show daily buckets over a short span.
- Only plain-text-like files are read client-side (no PDF/DOCX parsing).
- No streaming of model tokens; the CLI returns whole JSON results.

## Did the design remind me of a specific published system?

Partly, but not of one specific paper that I can name with confidence. The combination of a "space" of documents, a Q&A widget with source links, automatically clustered sticky-note whiteboards with "automatic vs. guided" modes, and an app-review pain-point tracker with k-means reads like an HCI research prototype of an AI-powered sensemaking workspace for UX researchers or product managers. I suspect it comes from a recent CHI/CSCW/UIST-style paper, but I don't recall its name or details. Nothing in the implementation came from a remembered description of that system.

What I did draw on is general knowledge of well-known products and techniques in this space:

- **Q&A with numbered citation chips and a "sources" row**: the common pattern in RAG chat tools such as NotebookLM and Perplexity.
- **Sticky notes colored by theme inside dashed group frames, on a pannable canvas**: the affinity-diagram convention of Miro/FigJam and research-repository tools such as Dovetail. The design only says "interactive whiteboard of grouped sticky notes".
- **Attributing each sticky note to its source document, and treating documents as participants**: from affinity-mapping practice in UX research. This is how I interpreted "user-specific sticky notes".
- **MMR sampling around the corpus centroid** for "representative document content": a standard IR technique, chosen by me.
- **Spreadsheet look (column letters, row numbers, formula bar)**: generic spreadsheet convention, used to honor "spreadsheet interface library" without a heavy dependency.
- **Apple's iTunes RSS reviews endpoint**: general knowledge of public App Store data sources. The design only says "app store review retrieval integration".
