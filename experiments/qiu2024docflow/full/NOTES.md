# Implementation notes — decisions the design did not determine

## Stack and libraries
- **Repository was empty**, so I chose one npm package: Vite + React 19 + TypeScript frontend, Express + `tsx` backend.
- **Pipeline canvas:** `@xyflow/react` (React Flow, v13 installed, which uses the `Changeset.applyTo` API).
- **Charts:** hand-written SVG for the threshold line chart and scatterplot; `d3-sankey` for the flow diagram.
- **State:** `zustand`. **CSV parsing:** `papaparse`. **Dimensionality reduction (tool_4):** `umap-js` with a seeded RNG, and a small PCA when there are fewer than 12 documents.
- **Vector search (tool_2):** a hand-written exact flat inner-product index (`server/vectorIndex.ts`) instead of an external library. Corpora are small, so exact search is fine.
- **Clustering (tool_3):** hand-written seeded k-means++ on cosine distance. When k is "auto", it picks k by silhouette, capped at `round(sqrt(n/2))+1` (at most 8). Without the cap, small answer sets broke into many tiny groups.
- **Tests:** `node:test` through `tsx`. I also wrote a Playwright walkthrough (`scripts/walkthrough.mjs`) that drives all 10 processes in the real UI.

## Model steps (no API key; everything goes through the Claude Code CLI)
- `callModel()` in `server/model/provider.ts` is the only provider boundary. It spawns `claude -p --output-format json --model <alias>` with `CLAUDECODE` removed, passes the prompt on stdin, runs in `/tmp`, allows 4 calls at once, times out after 180 s, and caches results on disk by (model, prompt). `callModelJSON` parses the JSON, validates it, and retries once if it is invalid.
- **Embeddings from a generative LLM.** The design calls for a dual-encoder embedding model (model_1), but the CLI cannot return vectors. My approach:
  - The *document encoder* prompt and the *question encoder* prompt (the two towers) ask the model for weighted canonical biomedical concept terms.
  - A deterministic feature-hashing vectorizer (1024 dimensions, text tokens weighted 0.4 plus concept phrases and words) turns text plus concepts into unit vectors.
- **Question-conditioned alignment.** A third model_1 prompt asks for an alignment weight r ∈ [0,1] for each document given the question. Each embedding is then moved toward the question: `a = norm((1−r)·d + r·q)`. tool_2 ranks documents by cosine(a, q). This makes "aligned_document_embeddings" literal, at the cost of one batched model pass over the candidate documents per question.
- **model_2 (extractive QA).**
  - The prompt asks for a verbatim 2–12-word span per document.
  - Extractiveness is enforced in code (`toVerbatimSpan`): a non-verbatim answer is replaced by the document sentence with ≥50% word overlap, otherwise it becomes "no answer".
  - Documents without an answer go into a separate "(no answer)" category and are not clustered.
  - My first prompt was too strict and returned mostly empty answers, so I loosened it to answer whenever the document addresses the question.
- **model_2 translate (answer embeddings):** a separate prompt normalizes each answer into canonical concept terms, then the same vectorizer is applied.
- **"Embedding network" choice:** shown as two networks: "BioDual-fast" (Claude Haiku, the default) and "BioDual-large" (Claude Sonnet). model_2 uses the same CLI model as the upstream encoder.
- Model calls are batched: 12 documents per encode/QA call, 15 per alignment call, 30 answers per answer-encoding call.

## Data formats
- **corpus:** any CSV with a header. The id column is detected (`doc_id|id|pmid|cord_uid|uid`), otherwise `rowN`. Default text fields are columns matching title/abstract/text/body/summary. The title column is the first one matching `title`.
- **Corpora on the server:** stored as JSON in `data/corpora/<sha1>.json`. Embedding sets are stored as concepts in `data/cache/embeddings/` and re-vectorized when loaded.
- **Document sets on pipeline links:** `{embeddingId, ids, scores?}`.
- **saved_pipeline:** `{version: 1, name, savedAt, corpusId, nodes[{id, type, position, settings}], edges[{id, source, target}]}`.
  - Saving writes it to the server *and* downloads a JSON file ("reuse or sharing"). Loading works from the server list or a file.
  - Computed results are not saved. After restoring, **"Run pipeline"** re-executes the components in topological order, and cached model calls make this fast.
- **Exported documents:** CSV with all corpus columns plus one column per categorizer stage (`C1: <question>`) holding the document's category.
- **Sample corpus:** 76 synthetic, fictional abstracts (COVID-19 transmission, vaccines and treatments, long COVID, immunotherapy, Alzheimer's, diabetes), generated once with the CLI.

## Interaction and layout
- **Layout:** left palette (drag a component onto the canvas, or double-click it), centre canvas, top toolbar (Run pipeline, Save, Load, Clear), and a minimap and zoom controls. Each component is a coloured card whose body holds its own UI (form, table, chart). There is a "starter pipeline" button.
- **Ports:** one input (left) and one output (right) per component. A component accepts only one input link; a new link replaces the old one. Connection rules:
  - Corpus can only feed the Encoder.
  - Encoder, Explorer, Categorizer and Mapper outputs can feed Explorer, Categorizer or Mapper.
  - Flow Explorer has no ports; it refers to categorizers by name.
- **Document Explorer:**
  - A query that ends with `?` runs semantic retrieval; anything else runs a case-insensitive substring search over the upstream encoder's text fields. A badge shows which mode will run.
  - With no query, it passes through and lists all input documents. This is how it acts as the "linked document explorer" for the Mapper.
  - The output is the documents with score ≥ threshold, capped at max results (default threshold 0.5, max 200).
  - The question's concepts are shown as chips.
- **Threshold chart:** opened with a button. It shows the sorted relevance scores, a shaded "kept" region, and a draggable cutoff line, plus a hover read-out and a list of the ±3 documents around the cutoff (click one to move the cutoff to it). Changing the threshold re-filters immediately and the new set flows downstream without new model calls.
- **Categorizer:**
  - Inputs: the question, and k from a menu (auto or 2–13).
  - Each category is shown as a row with a colour swatch, its name, a count bar, up to 3 example answers, and an expandable table of its documents with their answers.
  - Checkboxes choose the categories passed on to the output. If none is ticked, all categories pass on.
  - **Category names** use the two most frequent words in the group's answers, weighted by how distinctive each word is to the group, excluding stopwords and words from the question.
- **Stale results:** if a component's input gains documents it has not processed, it shows "Input changed — run again". A smaller input is just intersected with the existing results.
- **Mapper:** you lasso by dragging a freehand polygon, and the points inside are highlighted. "Clear lasso" resets the selection. Its output is the lassoed documents, or all documents when there is no lasso.
- **Flow Explorer:**
  - You choose the start and end categorizers. The path between them is found along the links, and every categorizer on it becomes a stage.
  - Documents that are not passed to the next stage end in a grey "not passed on" node.
  - Click a node or link to select its documents; shift- or cmd-click to add more. The selected documents are listed and can be exported as CSV.
- **Progress:** long model steps run as server jobs, polled every 0.8 s, and each component shows a progress bar and message. Errors appear inline on the component.
- **Styling:** neutral light theme with one colour per component type and a Tableau-10-like palette for categories.

## Departures from or additions to the design
- No new transformations were added to the expressions. "Run pipeline" just re-triggers the existing steps of processes 1, 2, 5 and 7 after a restore.
- Process 6's "passes their documents into another explorer and categorizer" is done by chaining components. It is not a special mode.
- The design's `retrieval_settings` gained "max results" next to the threshold ("and other retrieval options").

## Did the design remind me of a specific published system?
Yes, in general terms. A node-based canvas of retrieval and categorization components over biomedical literature, with question-based retrieval, extractive-QA answers clustered into categories, UMAP scatterplots and a Sankey "flow explorer", reminds me of the visual analytics tools built around the COVID-19 / CORD-19 literature collections around 2020–2022. I cannot name with confidence the exact paper this design was extracted from, and I did not look it up.

Choices that came from that background knowledge rather than from the design:
- Making the sample corpus mostly COVID-19 literature, and adding `cord_uid` to the id-column heuristics.
- Picking **UMAP** as the dimensionality reduction, a FAISS-style **exact inner-product index** as the "vector similarity search library", and **k-means** with an automatic k as the clustering algorithm. The design names only the algorithm categories.
- Framing model_1 as a BioBERT-style biomedical "dual encoder" in the UI labels ("BioDual-…").
- The component names (Document Explorer, Document Categorizer, Document Mapper, Flow Explorer) come from the design's wording, not from memory.
