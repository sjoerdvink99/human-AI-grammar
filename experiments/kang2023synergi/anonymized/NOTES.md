# NOTES — decisions the design did not determine

The design gives only structure. It has no goal, description, process names, representation descriptions,
references, or images, and every identifier is opaque (`r1` … `r20`). So almost every semantic decision below is mine.

## Overall interpretation
- **Domain and purpose.** I read the design as a reading-driven concept exploration tool. You highlight text in a
  document, get a concept map built from a corpus, collect concepts on a personal board, and the board suggests
  documents to read next. Process 6 ends back at `r1`/`r2`, which I read as a reading → mapping → reading cycle.
- **What each representation contains.** I inferred all of these and listed them in PLAN.md:
  - r1 document, r2 highlights, r3 focus highlights, r4 query terms, r5 term co-occurrence graph, r6 term weights
  - r7 document hits, r8 passages, r9 concept candidates, r10 concept relevance, r11/r12 top concepts and scores
  - r13 concept map, r14 cluster labels, r15 clicked node, r16 evidence sentences, r17 user board
  - r18 picked map nodes, r19 documents for the board, r20 chosen document
- **tool_6 is one component.** It appears in processes 2–6 with extract, select and execute, so I treated it as a
  single "corpus tool" (`server/corpusTool.ts`). tool_1 to tool_5 live in `server/pipeline.ts`.
- **What the model steps do:**
  - **model_1 translate** (graph → numeric*): the model assigns a 0–1 interest weight to each term-graph node.
  - **model_2 translate** (records → numeric*): the model scores each concept's relevance to the highlights.
  - I did not use embeddings, because the only provider is the Claude CLI.
- **Where r17_1 comes from.** Process 4 starts from `r13_2 + r17_1`, but nothing produces `r17_1`. I made it an
  empty board that persists in localStorage.
- **Process 5 loop.** It ends back in `r17_2 + r19_1`. Every structural board edit creates a new board version and
  reruns tool_6 extract automatically. Versions are kept (up to 50) and **Undo** steps back through them.
- **Evidence panel (r16).** It is read-only. The design does not let you open a document from it; only r19 → r20
  opens documents.

## Data and algorithms
- **Corpus.** 20 short documents on urban ecology and climate adaptation, which I wrote for this project
  (`server/seedCorpus.ts`). "+ Document" adds pasted text, persisted to `data/corpus.json`. The index lives in memory.
- **Text processing.** A custom tokenizer, a stopword list, and a naive singularizer. Concept candidates are runs of
  1–3 consecutive non-stopword tokens that do not cross punctuation. There is no POS tagger.
- **The tools, step by step:**
  - tool_6 extract: tf-idf over phrases in the highlights.
  - tool_1: sentence co-occurrence neighbours, ranked by count × idf, 4 per query term, at most 28 nodes.
  - tool_2: weighted BM25 (k1 = 1.2, b = 0.75), top 8 documents.
  - tool_3: cosine similarity between 2-sentence windows and the highlights, top 24 passages with no overlaps.
  - tool_4: at most 50 candidates.
  - tool_5 select: score ≥ 0.45, at most 18 and at least 6 concepts.
  - tool_5 compose: edges = shared passages + co-occurring sentences. Clusters come from a deterministic greedy
    modularity (local moving) pass, and singleton clusters are merged into one "other" cluster.
- **Board document scoring (r19).** Each node adds tf-idf of its label's phrase, with partial credit for multi-word
  labels. Each link adds a bonus when both ends occur in the same sentence. This makes renames and links change
  the suggestions.
- **Data formats.** Shared TypeScript types are in `shared/types.ts`. Process 2 streams over NDJSON, one
  `{stage, data}` line per representation.

## Model prompts and validation
- **Provider.** `callModel()` in `server/llm.ts` runs `claude -p --output-format json --tools "" --system-prompt …`
  with `--model sonnet` by default. It runs in the OS temp directory with `CLAUDECODE` removed from the environment.
- **Output format.** Every model step asks for JSON only. `callModelJson` extracts the JSON, validates it, and on
  failure retries once with the validation error included.
- **Validation rules:**
  - Weights and scores are clamped to [0, 1].
  - If more than 20 % of ids are missing, the result is rejected. Fewer missing ids default to 0.
  - Labels must be 1–6 words, distinct, and cover every cluster.
- **Prompt wording** is in `server/models.ts`. Each prompt uses only the preceding state:
  - model_1 sees the highlights and the term graph.
  - model_2 sees the highlights and the candidates.
  - model_3 sees the clusters' concept labels.
- **Generative step (`~`).** model_3 has a progress indicator and a **Regenerate labels** button. Labels appear
  directly on the map; there is no separate accept step, because no human review step follows in the design.

## UI, layout, interaction
- **Layout.** Three columns: reader with highlights | concept map with evidence and trace | board with document
  suggestions.
- **Highlighting.** Select text, then click the floating "Highlight" button. New highlights are checked as focus
  automatically. Checkboxes define r3.
- **Concept map.**
  - Static d3-force layout, with clusters pulled toward separate anchors.
  - Node size and opacity show relevance (r12); colour shows the cluster.
  - Only each node's 3 strongest links are drawn.
  - Click selects (r15); shift-, ⌘- or ctrl-click toggles a pick (r18).
  - Nodes already on the board get a green ring.
- **Board.**
  - Pill-shaped nodes in SVG; you can drag them.
  - Rename, add, delete, link and remove-link from a toolbar.
  - Dragging changes position without creating a new version.
  - When you add map concepts, the map links among them come along.
- **History.** Exploration rounds are kept as tabs (#1, #2…) so you can compare earlier maps. Highlights, rounds,
  board history and the current document persist in localStorage.
- **Look.** Plain CSS, serif reading font, an 8-colour palette.
- **Libraries.** React 19, Vite, Express, d3-force, tsx, vitest, TypeScript.

## Verification
- `npm run typecheck`, `npm run build` and `npm test` (11 tests) pass.
- A Playwright walkthrough ran against the running app and went through processes 1 → 6:
  - highlight → explore (about 12 s, labels such as "Urban Heat Island Mitigation")
  - node evidence
  - shift-pick 3 nodes → add to board → documents
  - rename + link → documents change
  - open a suggested document → highlight again
- `/api/labels` (regeneration) was checked separately.

## Did the design remind me of a published system?
**Not strongly.** It has no names, descriptions or references, so I could not tell which system it encodes.

The shape is loosely familiar from sensemaking tools for literature and documents:
- highlight-driven exploration over a corpus
- concept or "theme" maps with LLM-generated cluster labels
- a personal board or canvas that recommends further reading

That family includes LLM-assisted literature exploration tools and knowledge-mapping interfaces in the HCI
literature, for example systems that turn reader highlights into a navigable concept or keyword map. I cannot name
one system with confidence.

**Choices that came from that general knowledge rather than from the design:**
- the highlight → concept map → personal board → reading-list framing
- the "theme label per cluster" reading of model_3
- treating r19 as document recommendations
- the domain-neutral but document-based corpus

Choices that came directly from the structure:
- the pipeline order
- which representations are present at each step, and therefore what each prompt sees
- the loops, and which tool reuses which component
