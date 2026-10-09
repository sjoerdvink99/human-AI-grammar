# NOTES — decisions the design did not determine

The design contains only the eight expressions. It has no goal, system description,
process descriptions, representation descriptions, references or images. Every
identifier is an opaque `rN`, so **what each representation contains is my own decision**,
and so is the application domain.

## Interpretation of the representations

| id | design type | my choice |
|---|---|---|
| r1 | artifact multimodal * | documents: `{id,title,text,images[]}`; uploaded .txt/.md and images (png/jpg/gif/webp/svg). An image attaches to the text file with the same base name or a `-figN` suffix of it; otherwise it becomes an image-only document |
| r2 | artifact language * | per-document summary of 2–3 sentences plus 4–8 key concepts |
| r3 | artifact visual | 2D "overview map" scatter of the documents with cluster labels |
| r4 | artifact graph | a schema tree: root → dimensions → categories (exactly two levels) |
| r5 | artifact language * | model-proposed new dimensions or categories, each with a one-line rationale |
| r6 | instruction record | criteria `{focus, kind (dimension/category/any), attach-under, max}` |
| r7 | selection language * | a shortlist of r5 items with a reason for each (references r5 ids) |
| r8 | selection language | the single shortlist item the analyst accepts |
| r9 | instruction record | coding request `{dimensionIds[], docIds[]}` (all documents or the map selection) |
| r10 | artifact record * | one coding task per document × dimension, carrying that dimension's categories |
| r11 | selection record * | an assignment `{taskId, docId, dimensionId, categoryId, evidence quote}` that points into r1 and r4 |
| r12 | evaluation numeric * | model confidence from 0 to 1 per assignment |
| r13 | artifact language * | r13_1/r13_2: a one-sentence rationale per assignment. r13_3: a report paragraph per selected document |
| r14 | artifact visual * | one horizontal bar chart per coded dimension; bars are categories, made of document chips coloured by map cluster |
| r15 | selection record * | documents brushed or clicked on the map |
| r16 | artifact language | a Markdown report composed from r13_3 plus each document's coding and a coding summary |
| r17 | artifact visual | an SVG figure of the map with the selection highlighted |

## Process-level decisions

- **How the processes connect**: they are all panels of one workspace rather than separate modes. The design says nothing about triggers, so every process starts with a button or a direct manipulation. P1 can run again on new documents and recomposes the map.
- **P3 loop**: after the analyst accepts one shortlist item (r8), the tool adds it to r4. Then r5, r6 and r7 are cleared, because the loop returns to `(r1 + r4)`. The next round starts with "Propose candidates". The loop stops whenever the analyst stops.
- **P3 model inputs**: the candidate prompt uses document excerpts (r1) and the schema (r4) only, not r2, because r2 is not in that state. Candidates are dropped if they duplicate an existing node or attach to a dimension that does not exist. The criteria (kind and target) are **enforced in code** before the model selects. The model can only pick ids from the eligible list.
- **P4**: `[model match]` is one CLI call per document that covers all of that document's tasks, which keeps the number of calls down. Category ids are validated (an invalid id becomes `null` / "Unassigned"). The evidence quote is checked against the document text (case- and whitespace-normalised). If it is not found verbatim it is flagged in the UI (hatched chip, ⚠), not dropped. Recoding replaces assignments with the same taskId.
- **P5**: the analyst's edits are staged locally (several at once), then applied with "Apply edits". Only the modified assignments get new rationales. The model confidence is removed for overridden assignments ("set by analyst").
- **P6/P7 consistency**: when a category is deleted, its assignments become Unassigned. When a category is merged, its assignments move to the target. When a category moves to another dimension, its assignments in the old dimension become Unassigned. Chart edits (rename bar or title, merge bars by drag, reorder ▲▼, delete) are translated into the same schema edits (`chartEditToSchemaEdit`). That makes the schema the single source and the charts always derived from it.
- **Versions**: the schema version number and every earlier r4 are kept (`schemaHistory`). The chart version is shown in the UI. Earlier reports are kept (the last 10). I did **not** add an undo or revert control, because the design has no such step. An early undo I tried also left assignments inconsistent after merges, so I removed it.
- **Generative handling (`~`)**: a status line in the header shows "…ing" during calls. The UI polls the state while P1 runs, so summaries appear document by document. Every model output is parsed as JSON and validated, with one retry that includes the validation error. Only one model operation runs at a time (the server returns 409 Busy otherwise). Errors appear in the header.

## Model prompts

One system prompt per operation, each with a named role: EXTRACTOR (P1), SCHEMA SCOUT (P3 extract), CURATOR (P3 select), CODER (P4 match), EXPLAINER (P4/P5 translate), REPORTER (P8 translate). They are in `server/prompts.js` and every one asks for strict JSON with a given shape. Documents are clipped to 12,000 characters (1,500 for candidate proposals and 3,000 for reports). Images are passed as file paths, and only P1 enables the CLI `Read` tool (`--tools Read --add-dir uploads`). All other calls run with `--tools ""`.

## Deterministic tools

- Map layout: TF-IDF over the extracted concepts (as phrases and as single words) plus summary words → PCA to 2D (Gram matrix with power iteration, deterministic initialisation) → k-means with k ≈ √(n/1.5) (capped at 5) and farthest-point initialisation. Each cluster label is its two most frequent concepts.
- Report: Markdown, with an SVG figure generated on the server.

## Stack, layout, styling

- Node 20, Express, multer, plain ES modules. Vanilla JS with hand-built SVG; no framework, no build step, no charting library.
- Persistence: one JSON file, `data/state.json`. Uploads go to `data/uploads/`.
- Layout: three columns. Left: Documents and Overview map. Middle: Schema and Suggestions. Right: the coding form, Charts and the Assignment detail panel. The report opens in a modal dialog with .md and .svg downloads.
- Styling: neutral warm-grey background, white panels, a 5-colour categorical palette for clusters (chips in the charts use the same colours, so the map and charts are linked visually). Docs not in the current map selection are dimmed in the charts.
- Not supported: PDF parsing, streaming tokens, authentication, multiple workspaces.
- Sample data: six short invented case studies of urban-heat interventions, two of them with SVG figures.

## Verification

- `npm test` (7 tests of the deterministic tools) passes, and `npm run check` passes.
- I ran an end-to-end walkthrough against the real `claude` CLI through the HTTP API. It covered P1 (including reading an image), P2, two P3 loop rounds, P4, P5, P6, P7 and P8. Every transformation was reachable and produced valid output.
- I could **not** check the UI visually, because no headless browser was available. The frontend passed a syntax check and is served, but nobody clicked through it in a browser.

## Did the design remind me of a specific published system?

I don't recognise a specific published system with confidence. The opaque identifiers, missing descriptions and missing references made it impossible to pin one down. The overall shape felt broadly familiar, though: multimodal documents summarised into an overview visual, a human-built graph that a model helps grow, a model matching documents against structured records with scores and text explanations, linked visuals editable in both directions with the graph, and a brushed selection turned into a report. It resembles LLM-assisted **qualitative coding and literature-synthesis tools** in general (codebook-driven coding assistants, Elicit-style extraction tables, and visual-analytics systems that link a schema or hierarchy to charts).

Choices that came from that general background knowledge rather than from the design:

- reading r4 as a **codebook/schema** (dimensions → categories), r11 as **coded assignments with a verbatim evidence quote**, and r12 as **model confidence**;
- the verbatim-evidence check and the "unverified" flag;
- the literature-review framing (case-study documents, a per-document report paragraph);
- treating chart edits as codebook operations (merge and rename categories), as common in qualitative-coding tools.

The rest (the map algorithm, layout, prompts, sample domain and stack) are my own defaults.
