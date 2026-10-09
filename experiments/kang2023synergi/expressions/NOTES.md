# NOTES: decisions the design did not determine

The design contains only the six expressions. It has no goal, no system or process descriptions, no representation descriptions, no references and no images. Everything below was my choice.

## Interpretation of the design

- **paper**: a scholarly paper's full text, shown in a reader. Citation markers are rendered as their own spans so a clip knows which references it contains.
- **saved_clips**: highlighted passages. Each stores:
  - its text,
  - its source paper,
  - the bibliography entries of the citations inside the selection.
- **seed_references** (`tool_6 extract`): the works cited inside the selected clips, resolved in OpenAlex. A clip that cites nothing uses its own paper as the seed. At most 8 seeds.
- **citation_graph** (`tool_1 execute`): the seeds, plus up to 40 references per seed, plus each seed's 25 most-cited citing works. Edges are every citation among these nodes, using OpenAlex `referenced_works`.
- **context_embeddings** (`model_1 translate`): vectors for the selected clips and for every graph node (title plus the first 300 characters of the abstract). "Context" is read as the clips plus the graph.
- **ranked_papers** (`tool_2 execute`): personalized PageRank on the undirected graph (α = 0.85, 40 iterations). The teleport vector is 0.5 for seeds plus (max cosine similarity to any clip)² for every node. Top 30 are kept.
- **source_documents** (`tool_3 match`): ranked papers matched to an accessible full text. arXiv HTML is tried first, then ar5iv. Matching walks down the ranking until 8 documents are found.
- **citation_contexts** (`tool_4 extract`): sentences containing at least one `<cite>`. Each records:
  - the citing paper and its section,
  - the cited bibliography entries.

  Sentences shorter than 40 characters are skipped, and at most 35 are taken per document.
- **citation_embeddings** (`model_2 translate`): one vector per context sentence.
- **relevant_contexts** (`tool_5 select`): the top 80 contexts by maximum cosine similarity to the clip embeddings, with a minimum of 0.05.
- **thread_hierarchy_1** (`tool_5 compose`):
  - Average-linkage agglomerative clustering, cut into 3–6 top-level threads and 2–4 sub-threads, to depth 2.
  - Singleton outliers at the top level form one extra thread.
- **thread_labels** (`model_3 generate~`): one label (3–9 words) and a one-sentence summary per thread. The prompt is built only from the hierarchy and its context sentences. The output is validated: every thread id must be present and labels must be ≤100 characters. Invalid output is retried twice.
- **thread_hierarchy_2**: the tree with labels and summaries attached. The root is not labeled; it is shown as the list of top-level threads.
- **supporting_contexts** (`tool_6 select`): all contexts under the selected thread, sorted by relevance.
- **outline**: a tree of editable items. Each item can carry attached citation contexts.
  - Adding a thread creates a section with the thread's label. Sub-threads become sub-items, and contexts not covered by a sub-thread attach to the section.
  - Adding a single context creates an item whose text is the sentence.
  - `outline_1` is an empty outline.
- **references** (`tool_6 extract`): the unique works cited by the contexts in the outline, deduplicated by normalized title and numbered by first appearance. Each outline item shows its `[n]` numbers.
- **Process 5 loop**: references are re-extracted on every outline edit. Earlier outline versions are kept as undo history, 50 deep.
- **Process 6**: clicking a reference opens it in the reader (`tool_6 execute`). The lookup tries, in order:
  1. the arXiv id from the bibliography entry,
  2. OpenAlex title search, then that work's arXiv HTML,
  3. the OpenAlex abstract, marked "abstract only".

  New clips go into the same clip list, which is how processes 1, 2 and 6 share `saved_clips`.
- **Earlier rounds** of process 2 are all kept. A "Round n" selector switches between thread hierarchies. Contexts from all rounds stay available to the outline.

## Infrastructure and libraries

- **Stack**:
  - Vite + React 19 + TypeScript frontend with plain CSS and no UI library.
  - Express + TypeScript backend run with `tsx`.
  - `cheerio` for HTML parsing.
  - `node:test` for tests.
- **Data sources**:
  - OpenAlex for metadata, references, citing works and abstracts. Semantic Scholar returned HTTP 429 from this machine.
  - arXiv HTML and ar5iv for full text.
  - The client sends a generic User-Agent; no email address or other personal details.
- **Model provider**: the `claude` CLI, `claude -p --output-format json`, with `CLAUDECODE` removed from the environment. The prompt goes in on stdin and the result is read from the `result` field. Everything is behind `complete()` and `embed()` in `server/provider.ts`.
- **Embeddings**: the CLI has no embedding endpoint. The model translates each text into 4–8 weighted concepts, in batches of 40 with 4 calls in parallel (default model `haiku`). Code then hashes each concept phrase and its individual words into a 512-dimensional signed vector and L2-normalizes it. This is a stand-in for a real embedding model and is swappable in `embed()`.
- **Labels**: default model `sonnet`.
- **Long-running pipeline**: a background job on the server. The client polls `/api/jobs/:id` every 1.2 s and shows a per-step log named after the grammar steps, e.g. `tool_3 match`.
- **Persistence**:
  - All client state is in `localStorage`: paper, clips, rounds, outline, history.
  - HTTP and embedding results are in a disk cache under `.cache/`.
  - OpenAlex requests are spaced at least 120 ms apart and retried with backoff.

## Layout, styling and interaction

- **Layout**: three columns.
  - Left: the reader on top (arXiv id input), the clips list below, and the job log under the clips.
  - Middle: threads. A collapsible summary of seeds, ranked papers and source documents, the thread tree, and the supporting contexts of the selected thread.
  - Right: the outline, with the numbered reference list below it.
- **Clipping**: select text in the reader, then press the floating "✂ Save clip" button. Citation markers are shown as tinted chips whose tooltip gives the cited title. New clips are selected for the next run automatically.
- **Thread tree**:
  - A caret expands or collapses a thread.
  - A checkbox selects it for the outline (`selected_nodes`).
  - Clicking the label selects the thread (`selected_thread`) and shows its supporting sentences.
  - A count badge shows the number of sentences, and hovering shows the summary.
- **Building the outline**: tick threads or sentences and press "Add to outline", or drag a thread or sentence onto the outline, or onto an outline item to nest it.
- **Outline editing**: items are textareas with buttons to move up/down, indent/outdent, add a sub-item and delete. A ⠿ handle drags an item under another item. Attached sentences can be shown (❝n) and detached. There is an Undo button.
- **Visual style**: indigo accent, a serif reader font (Charter/Georgia), small relevance and rank bars instead of raw numbers.

## Model prompts (summarized; full text in code)

- **Embedding prompt** (`server/provider.ts`): "convert short scholarly texts into concept vectors … 4-8 concepts … 1-3 words, lowercase, singular, generic enough to be shared across related texts … weight 0.1–1 … return JSON `[{i, c:[[concept, weight]]}]`".
- **Label prompt** (`server/models.ts`): "help a researcher see the threads of prior work … clusters of citation sentences … for EVERY cluster id write a specific label (3–9 words) describing the shared idea or claim, sibling labels distinct, sub-thread labels more specific, and a one-sentence summary … return JSON". Each cluster shows up to 8 sentences, each truncated to 260 characters, plus the titles they cite.

## Known limitations

- Only papers with arXiv HTML can be opened in full text. Others are shown as abstract only.
- Bibliography parsing assumes the LaTeXML layout of authors, then title, then venue. Unusual bibliography styles can produce poor titles, and then poor OpenAlex matches.
- Concept-hash embeddings are coarser than real sentence embeddings.
- A run costs a few dozen CLI calls.

## Did the design remind me of a published system?

Yes. The expressions closely match **Synergi** (Hyeonsu B. Kang, Tongshuang Wu, Joseph Chee Chang, Aniket Kittur, *"Synergi: A Mixed-Initiative System for Scholarly Synthesis and Sensemaking"*, UIST 2023), which builds on their earlier **Threddy** system (UIST 2022) for clipping and organizing research threads while reading. I recognized the clip → citation graph → ranking → citation contexts → hierarchical threads with LLM labels → outline pipeline.

Choices that came from my memory of that work rather than from the design:

- **Interpretation of the representations**:
  - Calling the clusters "threads".
  - Reading `source_documents` as full texts from which citation sentences are extracted.
  - Treating the references in clips as the seeds.
- **Personalized PageRank for `tool_2 execute`.** My recollection is that Synergi used a random-walk-style ranking over a local citation graph. The design only says "execute".
- **Hierarchical clustering of citation-context embeddings** followed by LLM thread summaries.
- **A three-pane workspace**: reader and clips, a thread hierarchy with supporting sentences, and an outline whose items carry citations and a generated reference list. Dragging threads into the outline also comes from this memory.
- **Opening a cited paper from the outline to clip more.** The design specifies this step (process 6). I treated it as re-entering the reader because of that memory.

Choices I made independently of that system:

- OpenAlex and arXiv HTML. Synergi used Semantic Scholar and S2ORC, as far as I recall.
- Concept-hash embeddings, forced by having only the Claude CLI.
- All specific parameters: k, thresholds and caps.
- The UI details.
- No generated synthesis text in the outline. Synergi had more LLM summarization in the outline than this design specifies. I did not add it, because the design has no model step in processes 4–6.
