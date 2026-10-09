# NOTES — decisions the design did not determine

The design gave only the expressions of 10 processes. It had no goal, no system or process
descriptions, no representation descriptions, no references and no images, and the
identifiers are opaque (`r1` … `r46`). So **everything about what the representations mean
is my own reading**, based on role, medium, position and how the processes connect. Every
item below is a choice I made. None of it came from the design.

## Overall interpretation

- **Domain:** a workbench for exploring a text dataset semantically. `r1` (artifact tabular) is
  an uploaded CSV in which each row is one document. I could have read it as an arbitrary data
  table, but `r9`/`r15` (artifact language*) being "matched" out of `r1` pointed to text rows.
- **r2 (instruction graph, human compose):** a *pipeline graph* that links source columns to two
  outputs, "Document text" (embedded and searched) and "Metadata" (shown in tables). I chose
  this because r2 is composed from r1, conditions search and keyword search, and is exported
  and imported (P9/P10). A query DAG, an ontology or a filter tree would also have fit.
- **r3:** embedding config. **r4/r8/r27:** document vectors. **r7/r26:** query vectors.
  **tool_2 match:** cosine similarity. **r10:** similarity scores.
- **r8 (model_1 translate from r4 + r7 + r6):** the design has a second model step that turns
  r4 into r8. I implemented it as "embed the documents for matching", and the server cache
  returns the r4 vectors unchanged when nothing changed. Re-scoring or re-weighting by the
  query would also have fit.
- **P3:** r12 is a histogram of r10, and r13 (instruction numeric) is a similarity threshold
  set by dragging on it. r9_2 is the filtered results, shown as their own table. By the
  connections, P5 uses r9_1 (all results), not r9_2.
- **P4:** keyword search. Words are AND-ed, "quoted phrases" match exactly, matching is
  case-insensitive, and terms are highlighted. r2 is in the start state but not in the
  output, so I read it as "search the pipeline's document text".
- **P5:** "theme finding" among the search results. r17 = an extraction instruction
  ("what should be extracted from each result"). r18 = k, max words and the extractor model.
  model_2 extract = one short phrase per document. model_2 translate = a vector per phrase.
  tool_3 assign = k-means. tool_1 extract = cluster names from class-based TF-IDF top-3 terms.
- **P6:** drill-down. The user selects themes (r23 chips), which selects their documents
  (r24). The user then types a query (r25), the selected documents are embedded and matched,
  and the matches are re-clustered. r17/r18 are not in P6's states, so the extraction uses a
  fixed default instruction, k is automatic (`round(sqrt(n/2))`, clamped to 2–8), and
  matching keeps everything with score > 0. No r6 is present, so there is no top-k cap.
- **P7:** UMAP 2-D map of all r4 vectors (PCA under 15 points), a rectangle brush, and a table
  of the brushed rows. Points are coloured by P5 theme when themes exist (my addition, display
  only).
- **P8:** r39 = a two-level graph with P5 themes on the left and P6 sub-themes on the right.
  Edges are weighted by shared documents. r38 = minimum shared documents and "show unlinked
  themes". Clicking a node or edge (r41) lists its documents (r42/r43).
- **P9/P10:** r44/r46 = a JSON/YAML format toggle. r45 = the serialized pipeline (download plus
  shown inline). Import accepts a file or pasted text. It is validated: the `format` tag, that
  edges refer to existing nodes, that a text output exists, and that columns exist in the
  loaded dataset.

## Model steps (no API key; Claude Code CLI)

- **Provider:** `callModel()` in `server/model.ts` spawns
  `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … [--model …]`
  with `CLAUDECODE` deleted from the environment. It runs in the OS temp dir and sends the
  prompt on stdin. It is the only place a model is called.
- **Embedding without an embedding API:** this was the biggest forced decision. model_1
  "translate to numeric" asks Claude to score each text 0–9 on a fixed, user-editable list of
  **32 semantic axes**. Each score is divided by 9, and the result is the vector. Queries and
  documents use the same axes, so cosine works. The vectors are centred on the corpus mean
  before cosine so that shared baseline traits do not dominate. The default axes are tuned
  toward product feedback, to suit the sample data.
- **model_1 vs model_2:** separate system prompts. model_1 is "text embedding model".
  model_2 is "aspect embedding model" and "information extractor". Defaults: model_1 =
  `haiku`; model_2 extract = `sonnet` (selectable); model_2 translate = `haiku`.
- **Prompts:** these are in `server/steps.ts`. Texts are numbered and clipped to 700
  characters. Output is a JSON object (`{"vectors": [...]}` or `{"extractions": [...]}`).
- **Validation of generative output (`~`):** JSON is pulled out of fenced or plain output.
  Counts and dimensions must match exactly, scores are clamped, and a failed batch is retried
  once. The word limit on extractions is enforced in code after the model returns, not only
  in the prompt. Empty extractions become "none".
- **Batching and concurrency:** batch size 20 (editable, capped at 50) and 4 concurrent CLI
  calls. Embedding the 60-row sample takes about 35 s with haiku.
- **Cache:** an in-memory server cache keyed by (role, model, axes, text). It carries
  unchanged information forward (r4 → r8) and makes re-running cheap. It is lost on restart.
- **Loading states:** each running step shows which actor and operation is running, e.g.
  "model_2 extract: …". Errors are shown inline, and semantic search has a Retry link.
  Nothing streams.

## Stack, layout and styling

- **Stack:** Node 20, Express 5 API (run through `tsx`), Vite 6, React 19 and TypeScript, with
  no state library (React `useState` in `App.tsx`).
- **Libraries:** `papaparse` (CSV), `umap-js` (tool_4), `js-yaml` (YAML export/import), and
  `vitest` for tests. Charts are hand-written SVG, with no chart library.
- **Persistence:** none. State lives in the browser session. The CSV is capped at 1000 rows to
  bound model cost.
- **Layout:** a left sidebar for setup (P1, P9, P10: data, pipeline editor, embedding config)
  and a main area with four tabs: Semantic search (P2+P3), Keyword search (P4), Themes
  (P5+P6+P8, stacked top to bottom) and Map (P7).
- **Pipeline editor interaction:** click a column, then an output, to add or remove a link.
  Click a link to remove it. The separator between text columns is editable. A preview of the
  first document is shown. The default pipeline sends the column with the longest average
  text to "Document text" and the next three columns to "Metadata".
- **Tables:** row id, a score bar (when there is one), text, metadata columns, and extra
  columns such as the extraction. They show 50 rows, then "Show more". Each has CSV download.
- **Styling:** a neutral light theme with one blue accent and an 8-colour categorical palette
  for themes. Plain CSS in `src/styles.css`.
- **State resets:** a new search clears themes and drill-down. A new theme run clears the
  drill-down. Changing the pipeline or the embedding config marks the embeddings out of date.
  When a search runs before P1, its document vectors are stored as r4.
- **Search defaults (r6):** top-k 30, minimum score 0. **Theme defaults (r18):** k = 4, at most
  6 words.
- **Sample data:** `public/sample-reviews.csv` contains 60 invented reviews of a smart
  thermostat. I wrote them myself.

## Verification done

- `npm run typecheck`, `npm run build` and `npm test` (7 unit tests of the deterministic tools)
  all pass.
- A live API check against the Claude CLI: embedding 60 rows, a cache hit on re-embed, sensible
  ranking for "app loses wifi connection", and extraction.
- A headless browser walkthrough of all 10 processes (load sample → compose → embed → search →
  threshold → keyword → themes → drill-down → graph click → map brush → export → import) with
  no console errors. Screenshots are in `.screens/` (gitignored).

## Did the design remind me of a published system?

No single system for certain. The shape (tabular data → embeddings → semantic search,
LLM-extracted phrases → embeddings → clustering → term-based cluster names, iterative
drill-down, a 2-D embedding map with brushing, and a shareable pipeline config) reminded me of
a few things, and these choices came from that knowledge rather than from the design:

- **BERTopic** (Grootendorst, 2022). The embed → cluster → **class-based TF-IDF** naming
  chain for tool_3 assign + tool_1 extract (r21 → r22) comes directly from BERTopic's c-TF-IDF
  topic representation. So does using UMAP for tool_4.
- **LLooM** (Lam et al., CHI 2024, concept induction). Reading `model_2 extract` as "distil
  each document into a short phrase under a user instruction before clustering", and making
  r17 an extraction instruction, came from LLooM's distill-then-cluster idea. Unlike LLooM,
  the design names clusters with a tool, not a model, and I followed the design.
- **Embedding-map explorers** (e.g. Nomic Atlas, WizMap, Embedding Atlas). The scatter plus
  rectangle brush plus table of brushed rows for P7 follows that common pattern.

I could not identify the system that the P8 graph or the P9/P10 pipeline export/import came
from. The two-level theme → sub-theme graph and the column-to-output pipeline graph are my
own inventions to fill those steps.
