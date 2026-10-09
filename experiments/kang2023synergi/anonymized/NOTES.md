# NOTES — decisions the design did not determine

The design gives only typed structure: six processes, opaque identifiers (r1…r20),
and actor/operation pairs. It has no goal, no system or process descriptions,
no representation descriptions, no references and no images. So almost
everything about *what* the data is had to be decided. Below are all the decisions,
grouped by kind.

## 1. Domain and meaning of each representation

| id | design type | my interpretation |
|---|---|---|
| r1 | artifact language | a document being read: a paper's abstract (or TLDR), or any pasted text |
| r2 | selection language* | text spans the user highlights in r1 |
| r3 | selection language* | the subset of highlights ticked for exploration |
| r4 | artifact record* | seed papers found by keyword search on each span |
| r5 | artifact graph | one-hop citation graph (references + citations) around the seeds, edges carrying citation-context sentences |
| r6 | artifact numeric* | model-assigned relevance (0–1) of each graph node to the spans |
| r7 | artifact record* | top-ranked papers with details fetched |
| r8 | artifact language* | citation-context sentences about those papers (abstract text when none) |
| r9 | artifact record* | cleaned, de-duplicated snippet records `{id, text, paperId, sourcePaperId, kind}` |
| r10 | artifact numeric* | one vector per snippet |
| r11/r12 | record*/numeric* | snippets (and their vectors) that survive filtering |
| r13 | artifact graph | hierarchical cluster tree of snippets (r13_1 unlabeled, r13_2 labeled) |
| r14 | label language* | model-generated cluster names (+ one-sentence summaries) |
| r15 | selection graph | the cluster the user clicks |
| r16 | artifact record* | all snippets under that cluster, with their papers |
| r17 | artifact graph | the user's own outline (headings + snippet items), r17_1 initially empty |
| r18 | selection graph* | clusters ticked (or dragged) for adding to the outline |
| r19 | artifact record* | papers cited by outline items |
| r20 | selection record | one paper clicked in r19 |

- Interpreted "tool_6" (used for four different operations) as one "paper/library service" with four functions.
- `tool_6 extract` r3→r4: deterministic keyword query (stop-word removal, citation markers stripped, first 8 content words) sent to paper search, 2 hits per span, max 5 spans, max 8 seeds. If the document is itself a paper and fewer than 2 seeds are found, the document's paper is added as a seed.
- `tool_1 execute`: up to 60 references and 40 citations per seed. Per-seed failures are skipped. The graph fails only if it has no edges at all.
- `model_1 translate`: candidate set capped at 80 non-seed nodes, ranked by graph degree then citation count (a deterministic pre-cap I added inside tool_1/model_1 to bound prompt size). Seeds always score 1.
- `tool_2 execute`: keep nodes with score ≥ 0.3, top 16, plus seeds. Batch-fetch details (TLDR, abstract).
- `tool_3 match`: contexts on edges where the retrieved paper is cited, plus contexts where it cites a seed. Abstract fallback when there are none.
- `tool_4 extract`: whitespace cleanup, min 40 / max 600 chars, abstracts cut to 2 sentences, dedupe on normalized text, ≤4 snippets per paper, ≤60 total.
- `model_2 translate` ("embedding"): no embedding API was available, and every model step had to use the Claude CLI. So Claude induces 8–12 themes and returns a membership vector (weights in [0,1]) per snippet. The output is validated: wrong-length or missing vectors are zero-filled and then dropped by tool_5 select. A real embedding model can be swapped in at this one function.
- `tool_5 select`: drops snippets whose vector has no weight > 0.05.
- `tool_5 compose` r13_1: average-linkage agglomerative clustering on cosine distance. The dendrogram is cut into a 2-level tree: k1 = clamp(round(√(n/2)), 2, 7) top themes, and themes with >5 snippets get 2–4 sub-themes.
- `model_3 generate~`: one call labels all internal nodes (2–7 word label + 1-sentence summary). Missing labels fall back to "Unnamed cluster N". The `~` is handled with a progress view, a "Regenerate cluster names" button, and earlier rounds kept in a dropdown.
- `tool_5 compose` r13_2: labels attached to the tree. Root labeled "All themes".
- Process 4 compose: a cluster becomes a heading whose children mirror its sub-clusters, with snippet items as leaves. If both a cluster and its descendant are ticked, only the ancestor is added. Users choose the target heading from a dropdown, or drag a cluster onto any heading.
- Process 5 loop: `tool_6 extract` (r19) is recomputed on every r17 change. The design's loop has no explicit stop, so the user stops it by doing something else.
- Process 6: `tool_6 execute` = fetch the paper and present title, authors/year and abstract (or TLDR) as r1_2. Earlier documents stay selectable from a dropdown, and highlights are kept per document.

## 2. Data formats and sources
- Paper data: Semantic Scholar Graph API (public, no key). It is the only free source I know with citation contexts. Requests are serialized at ≥1.1 s apart, retried on 429/5xx, and disk-cached in `.cache/s2`.
- OpenAlex fallback (added during implementation because S2's shared pool returned 429 for every request): a 5-minute circuit breaker, with `W…` ids routed to OpenAlex. OpenAlex has no citation contexts, so snippets become abstracts. Cached in `.cache/openalex`.
- Progress is streamed from `/api/explore` as NDJSON events (`step`, `done`, `error`).
- Shared TypeScript types live in `shared/types.ts`, named after the design ids.

## 3. Model prompts / provider
- One provider function: `server/model.ts callModel()`. It spawns `claude -p --output-format json --model $MODEL(sonnet) --tools "" --no-session-persistence --system-prompt … --json-schema …`, with `CLAUDECODE` deleted from env and cwd set to the OS temp dir. The prompt is sent over stdin, and `structured_output` is read, with a regex JSON fallback on `result`. Timeout is 240 s.
- Three separate prompts/schemas (model_1, model_2, model_3) are in `server/pipeline.ts`. Their wording is my own.
- All numeric outputs are clamped to [0,1] and all indices are validated.

## 4. Libraries and stack
- Vite + React 18 + TypeScript frontend. Express + tsx backend. `concurrently` for `npm run dev`. `node:test` for tests.
- No state library: React state + `localStorage` persistence (docs, highlights, explorations, outline). No database.

## 5. Layout, styling, interaction
- Three columns: Reader | Related work map | Outline. Sticky column headers. Neutral off-white palette with one blue accent. Serif type for reading text and snippets, sans-serif for UI.
- Highlighting: select text, and a floating "Highlight" button appears. Clicking a highlight toggles whether it is ticked for exploration, and new highlights start ticked.
- Starting document: search for a paper ("Open a paper") or paste text.
- Map: a collapsible tree with size badges and checkboxes. Top level starts expanded. Clicking a name shows the detail pane (r16) beside the tree with snippet, "about"/"written in" papers and relevance score.
- Pipeline progress: a numbered list of the 10 automated steps labeled with their design actor (`tool_1 execute` etc.).
- Outline: double-click or ✎ to edit, ↑ ↓ to reorder, ⇤ ⇥ to outdent/indent, + for a sub-heading, × to delete, and drag to reparent. Tools appear on hover. Also "Copy as Markdown" and "Clear".
- Errors appear in a dismissible header banner.

## 6. Verification status
- `npm run build` (tsc + vite) and `npm test` (4 tests) pass.
- Process 2 was run end-to-end through the real API: 3 Claude CLI calls succeeded, and an 18-snippet, 3-theme labeled tree was produced. This run used OpenAlex because S2 was rate-limited, so the citation-context path ran only in unit tests. `/api/relabel`, `/api/paper/:id` and `/api/search` were exercised through the Vite proxy.
- The browser UI (processes 1, 3, 4, 5, 6 interactions) was type-checked and built but **not clicked through**, because no browser automation was available in this environment.

## 7. Did the design remind me of a published system?

Yes. Even with opaque ids, the shape of process 2 strongly suggested **Synergi** (Kang, Wu, Chang, Kittur, UIST 2023, "A Mixed-Initiative System for Scholarly Synthesis and Sensemaking"). The shape was: highlight text in a paper → extract → graph execute → model translate to numbers → retrieve → match → extract → model translate to numbers → select → compose a graph → model-generated labels → user selects threads into their own editable outline → open a paper and highlight again. As I remember it, that system lets a reader select citations or passages in a paper, walks the local citation graph, ranks papers, pulls citation-context snippets, embeds and hierarchically clusters them, has an LLM name the clusters, and lets the user drag threads into an editable outline. (While testing the paper-search endpoint, one of my queries happened to return that paper's own record. I did not read it beyond the title and the first sentence of the abstract that showed in the terminal.)

Choices that came from this recollection rather than from the design:
- The whole domain (scholarly literature, papers, citation graph). The design never says "paper".
- r5 as a citation graph, and r8 as **citation contexts** (sentences in which papers describe each other). This is also why I chose Semantic Scholar, for its context data.
- r6 as a relevance ranking over graph nodes. I recall the original used a graph-ranking method. I used an LLM score because the step is a model step.
- r10 as embeddings of snippets and r13 as a **hierarchical clustering** tree. "compose → graph" alone does not force hierarchy.
- r14 as cluster **names** made by an LLM.
- r17 as an editable **outline** that clusters are dragged into, and r19 as the papers referenced by it.
- Process 6 as "open a paper from the outline in the reader and highlight again".

Choices that are my own and not from that system: the keyword-query seed extraction, the theme-membership vector in place of a real embedding, the two-level dendrogram cut, the OpenAlex fallback, the pasted-text option, the three-column layout and all styling, and localStorage persistence.
