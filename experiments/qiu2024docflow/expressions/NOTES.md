# NOTES — decisions the design did not determine

The design has ten process expressions and nothing else: no goal, no system or process descriptions, no
representation descriptions, no references, no images. Everything below was my choice.

## Overall interpretation
- **What the system is for:** a visual pipeline builder for exploring a text corpus. `pipeline_1` (instruction
  graph, composed by a human) became a node-and-edge canvas. Each node kind runs one process.
- **Processes as node kinds:** P1 → *Embed documents*, P2 → *Semantic search*, P3 → *Relevance threshold*,
  P4 → *Keyword search*, P5 → *Categorize*, P6 → *Refine categories*, P7 → *Document map*, P8 → *Category flow*.
  P9 and P10 are the Save and Load controls in the top bar. `corpus_1` is global state; its node is the source.
- **Allowed connections:** embed←corpus, search←embed, threshold←search, keyword←corpus,
  categorize←search **or threshold**, refine←categorize, map←embed, flow←refine. Taking threshold output into
  categorize is my addition. The design only feeds `retrieved_documents_1` into P5.
- **Triggers:** each node has a Run button (on the node and in the inspector). Nothing runs on its own, except:
  the threshold selection updates live as the threshold changes, the Sankey recomposes live as the flow extent
  changes, and the lasso selection updates when you release the mouse. Those steps are cheap and deterministic.
- **Starter pipeline:** a button that builds a canvas with every node kind already connected. You can also start
  from an empty canvas and add nodes from the palette by dragging or clicking.
- **No loops:** none of the processes ends in an earlier state, so no loop controls were added. Re-running a node
  replaces its output. Earlier rounds are not kept.

## Model steps (all go through `callModel` in `server/model.ts`, which runs the Claude Code CLI)
- **model_1 = embedding role** (`--model haiku`, with a "you are an embedding function" system prompt).
  Claude does not expose embeddings, so an "embedding" here is a vector of 0–9 scores on a list of **concept
  axes**. Each document is scored on each axis, then the vector is L2-normalised. `embedding_settings` is that
  axis list, which you can edit (24 general topics by default), plus a batch size (15 documents per call).
- **question_embedding:** the same scoring applied to the question.
- **aligned_document_embeddings:** a second model_1 pass over every document with the question in the prompt.
  The model scores only the content that bears on the question, and an irrelevant document gets all zeros.
  These vectors are **not normalised**: their magnitude measures how much relevant content a document has.
- **tool_2 match:** cosine(question_embedding, aligned embedding), dropping zero scores, then top-k and
  min-score from `retrieval_settings` (defaults: top 20, min 0). If the question has no topical content its
  embedding is all zeros, and the match falls back to ranking by aligned magnitude. I added this after the
  end-to-end walkthrough: the follow-up question "What response is mentioned?" retrieved nothing without it.
- **model_2 = reading role** (`--model sonnet`).
  - *extract:* gives one short answer per document (at most `maxWords` words, default 5). The answer is
    "not mentioned" when the document does not answer the question. The word limit is applied again in code.
    Batches of 12 documents per call.
  - *translate:* in one call over the distinct answers, the model picks N facets (default 12) and scores every
    answer on every facet. Those scores are the answer embeddings.
- Every model output is validated as JSON (vector counts and dimensions, number of answers), with one retry.
  Results are cached on disk, keyed by a hash of the inputs. Up to 4 CLI calls run at once.
- None of the steps is marked `~` in the design. I still added loading spinners with step text, error messages,
  and re-running.

## Deterministic tools
- **tool_3 assign:** k-means (k-means++ seeding, 8 seeded restarts). `category_settings.k` is either a fixed
  number from 2 to 8 or "auto", which picks k by silhouette score. Categories are numbered by size.
- **tool_1 extract (category names):** the most frequent answer in the category (case-insensitive; ties go to
  the shorter answer). The top 5 answers are shown under each name.
- **tool_4 translate:** UMAP (`umap-js`) with seeded randomness. The number of neighbours and the minimum
  distance can be changed.
- **tool_1 compose (category_flow):** a layered graph: optional root → category → nested category. Documents
  from categories you did not choose go to "not refined". Documents in chosen categories that the follow-up
  question did not retrieve go to "not retrieved by follow-up". `flow_extent` = {start from root, show
  categories not refined, show documents not retrieved, minimum documents per band}.
- **Keyword match:** a literal substring search over all columns, with case-sensitive and whole-word options.
  Hits are counted and highlighted.
- **Export (`exported_documents`):** a CSV download of all corpus columns plus the category columns. Every
  document table also has an Export CSV button.

## Data formats
- Corpus: a CSV file with a header row, parsed with PapaParse. The ID column is auto-detected (`id`). Text
  columns are auto-detected (title/text/body/abstract/…), falling back to the column with the longest values.
  You can change both. The model reads text-column values joined with ". ", cut to 1500 characters.
- Documents are kept as corpus row indices. Scores are kept in arrays parallel to the rows.
- A saved pipeline is a JSON record `{name, savedAt, pipeline: {corpusName, nodes: [{id, position, kind,
  settings}], edges}}` stored on the server. Corpus data and node results are **not** saved. Loading a pipeline
  clears the results and warns you if it was saved with a different corpus.
- Sample corpus: 48 short news items I wrote, in 6 sections (`public/sample-corpus.csv`).

## Layout and styling
- Top bar (corpus status, Starter pipeline, name field, Save, Load menu) · left palette · centre React Flow
  canvas · right inspector (~44% of the width) showing the selected node's settings, Run bar, and results.
- Numbers are shown as bars rather than raw arrays: average axis weights, the question's strongest axes, and
  score bars in tables.
- Threshold chart: a 20-bin histogram with a red threshold line you can drag, plus a slider. Bars above the
  threshold are coloured.
- Map: an SVG scatter plot with a free-form lasso, a hover preview of the document, and optional colouring
  by any corpus column.
- Sankey: `d3-sankey`. Category colours match the category chips. Click a band or a bar to select it; click
  the background to clear the selection.
- Neutral slate palette, system font, Tableau10 colours for categories.

## Libraries
React 19 + Vite + TypeScript, Zustand, @xyflow/react (v13), d3 + d3-sankey, umap-js, PapaParse, Express,
tsx, Vitest; Playwright for a one-off UI walkthrough (not a project dependency).

## Verification
`tsc -b`, `vite build`, and 7 Vitest unit tests all pass. A Playwright walkthrough against the production
server, with real CLI calls, ran every process: compose (starter), embed, search, threshold, keyword,
categorize, refine, flow (band selection → table), map (lasso → 17 documents), save, then load. All steps were
reachable, and the browser console showed no errors.

## Did the design remind me of a published system?
Yes, in part. The overall shape reminded me of **LLooM** (Lam et al., CHI 2024), and of LLM-assisted
qualitative-coding tools for "asking questions of a corpus" more generally. Those tools take a corpus, have
an LLM extract an answer from each document, embed and cluster the answers into concepts, and refine
iteratively. The question-conditioned ("aligned") document embeddings also reminded me of
instruction-conditioned embedding work (InstructOR-style "embed for this task"). The scatterplot with lasso
and the Sankey flow between category levels are generic visual-analytics idioms. I did not recognise one
specific system that combines all of them with a node-based pipeline editor.

Choices that came from that background rather than from the design:
- Treating P5 as "ask a question of every document → short answer → embed answers → cluster → name the
  cluster", and naming categories after their answers. The design's identifiers point this way, but the
  short-noun-phrase answer format and the "not mentioned" answer came from my familiarity with these tools.
- Reading "aligned" document embeddings as embeddings conditioned on the question, rather than a geometric
  alignment such as Procrustes.
- Using k-means with silhouette-based auto-k for clustering, and UMAP for the map, which are the usual
  defaults in that literature.
Everything else (concept-axis embeddings via the CLI, the zero-vector fallback, the flow-extent options,
the node set and allowed connections) came from my own reading of the expressions.
