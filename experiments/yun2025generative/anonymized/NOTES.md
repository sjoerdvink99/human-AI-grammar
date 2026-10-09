# NOTES — decisions the design did not determine

The design had no goal, no description, no process descriptions, no representation descriptions, no references and no images. The identifiers are opaque (`r1`…`r35`). Everything below that goes beyond the roles, media, operations and connections was my choice.

## Meaning of the representations (inferred)

* r1* = a corpus of text documents supplied by the user. The design does not say where it comes from, so the user can load a built-in sample, upload `.txt`, `.md` or `.json` files, or paste text separated by `---`.
* r2* = one 2–3 sentence summary per document (P1 "compose").
* r3 = a question. r4 = its embedding. r5* = retrieved passages. r6 = the answer. r7* = citations as `{passage_id, doc_id, quote}` records. I read P2 as retrieval-augmented question answering.
* r8* = document embeddings. r9* = k-means groups. r10* = topic labels. r11* = labels joined to their documents. r12* = per-topic summaries. r13 = a corpus overview. r14 = a 2-D topic map. I read P3 as automatic topic mapping.
* r15* = selected documents. r16* = user themes, one per line. r17* = selected documents grouped under the themes. I read P4 as a user-guided version of P3 that produces a second map version (r14_2).
* r18 / r19 = a question about the map and its answer.
* r20 = a search query. r21* = paper records from arXiv. I chose arXiv because "execute" on an instruction, with a record collection as output, suggested a search API.
* r22* = title + abstract text. r23* = metadata (id, title, year, category, authors, url). r24* = embeddings. r25* = k-means cluster ids. r26* = up to 5 representative texts per cluster, nearest the centroid.
* r27* = cluster labels with a one-sentence description. r28 = a per-paper table. r29 = a label × year pivot table. r30 = a stacked bar chart of papers per year.
* r31* = user themes. r32* = a theme label per paper. The model assigns each cluster to one theme, and the papers inherit their cluster's theme. Labels are limited to r31 or "Other", and the code enforces this (JSON-schema enum plus normalisation).

## Actors

* `model_1` = Claude through the local Claude Code CLI: `claude -p --output-format json --no-session-persistence --tools "" --json-schema … --system-prompt …`, with `CLAUDECODE` removed from the environment and the prompt sent on stdin. It is behind `callModel()`. Outputs are validated, with one retry that includes the validation error.
* `model_2` (translate language → numeric) = a local sentence-embedding model, `Xenova/all-MiniLM-L6-v2`, via `@huggingface/transformers`. This departs from the "every model step through the Claude CLI" instruction: the CLI cannot return embedding vectors, and asking an LLM to invent vectors would be unreliable and very slow. The step is behind `embed()`. It falls back to a deterministic hashing vectoriser if the model cannot be loaded, and that vectoriser is also selectable with `MODEL2_PROVIDER=hashing`.
* `tool_1` match = cosine top-k retrieval (P2), k-means grouping (P3), a label↔group join (P3), lexical TF-IDF theme matching (P4) and centroid-nearest representatives (P7/P8). P4 uses lexical matching because the design has no model_2 step in P4. Documents that share no terms with any theme go to "Other".
* `tool_2` translate = PCA over TF-IDF vectors of the topic label and summary texts, then overlap relaxation. Bubble radius grows with √(number of documents), and document dots sit on a ring inside their topic. I derived the layout from r12/r13 only, since those are the inputs in the design.
* `tool_3` = decompose, k-means assign (seeded, deterministic) and table composition. `tool_4` = a pivot table plus a server-rendered SVG stacked bar chart. `tool_5` = the arXiv Atom API.

## Parameters

* Topic count k defaults to round(√n), clamped to 2–8. For literature clusters the default is round(√(n/2)), clamped to 2–8. The user can override both.
* Documents are split into passages of about 700 characters on paragraph and sentence boundaries. Retrieval returns the top 6 passages.
* P1 sends documents to the model in batches of 10, at most 3 calls at a time.
* Search returns 60 results by default (options 30, 60, 100 and 150).

## Model prompts (summarised; full text is in `server/processes/*.js`)

* P1: "Summarize each document in 2–3 sentences (max 60 words)", with an id-keyed schema. The code checks that every id has a summary.
* P2: "Answer using only the provided passages; cite as [passage_id]; give exact verbatim quotes." Each quote is checked against its passage after whitespace and case normalisation. Citations that fail the check are dropped and counted in the UI as "rejected".
* P3 labels: "distinctive label of 2–5 words, unique". Uniqueness and length are validated.
* P3/P4 compose: "2–3 sentence summary per topic keeping the label exactly, plus a 3–4 sentence overview." The code checks that every label has a summary.
* P5: the map is serialised as JSON: overview, canvas size, and for each topic its label, summary, x, y, radius and document titles. The system prompt explains that nearby topics are similar and larger circles hold more documents.
* P7: "label of 2–6 words and one-sentence description per cluster", given the search query and the representative papers.
* P8: "choose the single theme that best fits (or Other) with a one-sentence rationale".

## Interaction, layout and styling

* There are two tabs, Documents and Literature search. Documents uses three columns: the document list with selection on the left, the topic map in the middle, and question answering on the right. Literature uses two columns: search results, and the analysis.
* Human select (P4) works through checkboxes in the document list or by clicking document dots on the map. Both update the same selection. Select all and clear buttons are provided.
* Human specify (P4/P8) uses a textarea with one theme per line, inside a collapsible section.
* Map versions (v1 automatic, v2 themed, …) are all kept and can be switched with version buttons, because r14_1 and r14_2 are distinct versions. P5 answers are stored per map version. Literature analyses are also kept as versions.
* For generative steps, the triggering button shows a live elapsed-seconds counter and all buttons are disabled while it runs. Errors appear in an alert. A "Regenerate" button re-runs P2, and re-clicking a build button produces a new version. There is no streaming, because the CLI JSON mode returns a single result.
* Clicking a citation highlights the quoted span in the source document and scrolls to it.
* Visual style: a neutral light theme, a system font, a Tableau-10-like categorical palette, and SVG for both the map and the chart.
* State is held in server memory as a single workspace and restored into the page on reload. Nothing persists across server restarts.

## Libraries and stack

Node 20, Express 5, `@huggingface/transformers`, a framework-free HTML/CSS/JS frontend with no build step, and `node:test` for the tests.

## Verification performed

* `npm test` passes 12 of 12 tests on the deterministic tools.
* `npm run check` passes.
* I called every process P1–P8 against the running server with the real Claude CLI and arXiv, and each returned valid output. The browser UI was **not** checked visually, because no headless browser was available. The front-end code was syntax-checked only.

## Did the design remind me of a published system?

Somewhat, but not of one specific system. Taken together, the chain embed → cluster → LLM label → LLM summarise → 2-D map, the user-supplied themes, and question answering over the corpus look like the recent family of LLM-assisted topic modelling and corpus sensemaking tools. Examples are BERTopic with LLM representations, TopicGPT, LLooM (concept induction), and "topic map" style interfaces such as Nomic Atlas. P6–P8 (search a paper database, then cluster, label and chart papers per year) resembled LLM-assisted literature review and mapping tools. I did not identify any one system with confidence.

These choices came from that general knowledge rather than from the design:

* Reading `model_2 translate` → numeric as sentence embeddings, and `tool_1 match` as cosine or k-means matching (a BERTopic-style pipeline).
* Labelling clusters from representative documents nearest the centroid.
* Making P2 retrieval-augmented QA with verifiable quote citations.
* Choosing arXiv as the search backend, and a label × year stacked bar chart as the visual for r30/r35.
* Rendering r14 as topic bubbles sized by document count, which is common in topic map interfaces.
