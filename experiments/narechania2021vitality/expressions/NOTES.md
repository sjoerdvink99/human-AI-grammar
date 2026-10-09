# NOTES — decisions the design did not determine

The design gave only six expressions: no goal, description, representation descriptions, references, or images.
Everything below was my choice.

## Data
- **Source data.** `dblp_records` implies DBLP, but no dump was available offline. `pipeline/make-sample.js` generates a deterministic **synthetic** DBLP-style sample: 175 rows, 14 visualization subtopics × 5 paper types, fake authors, DOIs `10.9999/synthetic.*`, some off-venue rows, some missing abstracts, some duplicates. It is not real literature. Real files can replace it.
- **Record formats.** dblp row = `{key, title, authors[], year, venue, doi}`; abstracts come from a separate `{doi: abstract}` file, standing in for an abstract service, since DBLP has no abstracts.
- **tool_1 select.** Keeps 5 visualization/HCI venues (`TARGET_VENUES`) and drops others (SIGMOD, NeurIPS, ICSE, Bioinformatics).
- **tool_2 extract.** Joins abstracts by DOI and extracts 5 keywords per paper with a deterministic frequency-based uni/bigram extractor. Title words count twice.
- **tool_3 modify.** Normalizes whitespace and trailing periods, removes duplicate titles, drops rows without abstracts, strips DBLP homonym digits from author names, and assigns ids `p0001…`.
- **Persistence.** `data/corpus.json` stores papers, both vectors, and both 2-D projections. Model outputs are cached by title in `data/cache/` so the pipeline can resume. Saved papers exist only in browser memory until they are downloaded as `saved_papers.json`.

## Model steps (Claude CLI)
- **Single provider function.** `callModel(prompt)` in `server/llm.js` spawns `claude -p --output-format json --model haiku --tools ""` with `CLAUDECODE` deleted from the environment. It reads `result` from the envelope and extracts JSON. Haiku is the default for speed; set `CLAUDE_MODEL` to change it.
- **Embeddings.** An LLM CLI cannot produce SPECTER or GloVe vectors, so each model role returns an **interpretable vector** instead:
  - *model_1 (the "SPECTER" role, document-level)*: rates each paper from 0 to 1 on 32 fixed research-facet axes, judged by overall document meaning. The same prompt embeds the working abstract in process 4, so the query and the corpus share one space.
  - *model_2 (the "GloVe" role, word-level)*: rates how prominent each of 48 fixed vocabulary terms is in the title and abstract, judged by words rather than topic.
  - The two roles use separate prompts and axis sets, so they produce different spaces and different maps.
- **Output format and validation.** Each answer is sparse `{"vectors": {id: {"axisIndex": value}}}`. I switched to this from dense arrays after Haiku returned a 50-length array where 48 were expected. Validation rejects out-of-range indices, non-numbers, and all-zero vectors. Values are clamped to [0,1] and then L2-normalized. Each batch of 12 papers gets up to 3 attempts, with 4 calls running in parallel.
- **Prompts.** The full prompt text is in `server/embeddings.js` (`specterPrompt`, `glovePrompt`).
- The identifiers `specter_*` and `glove_*` are kept so the code traces to the design, but the vectors do **not** come from SPECTER or GloVe.

## Algorithms
- **tool_4 projection.** UMAP from `umap-js` with nNeighbors 15, minDist 0.1, a fixed-seed RNG, and coordinates scaled to [0,1].
- **tool_6 match.** Cosine similarity to the **centroid of the seed vectors**; seeds are excluded from results. Settings are the embedding space (specter/glove) and k (1–100, default 20). Process 4 matches only in the specter space, because the design routes it through model_1.
- **tool_5 match (lasso).** Point-in-polygon test in projection coordinates. Only currently visible (filtered-in) papers can be selected.

## Layout, styling, interaction
- **Stack.** Express plus vanilla ES modules and `<canvas>`, with no build step. Tests use `node:test`.
- **Layout.** Three columns: filters and the overview (meta view) on the left, the scatterplot in the centre, and tabs on the right (Collection / Similar papers / Search by abstract).
- **Filters.** Free text over title and abstract, author substring, keyword substring, year range, and venue checkboxes. They apply live on input. Clicking a keyword in the overview fills the keyword filter.
- **Meta view.** Tables with bars for papers per year, venues (filtered count over total), top authors, and top keywords.
- **Canvas.**
  - Points are coloured by venue (Tableau-like palette) or year; filtered-out points turn grey.
  - Lasso-selected points get a black outline. Seeds are large red dots. Similar papers are orange, sized by normalized score.
  - Hover shows a tooltip, click shows the abstract in a detail panel, and shift-click toggles a seed.
  - A projection dropdown switches between the two maps.
- **Collection table.** Sortable by title, year, and venue. Lasso-selected rows are highlighted and listed first. Each row has a "+ seed" button, and at most 400 rows are rendered.
- **Similarity table.** Score bar, paper, year, venue, and a "Save" checkbox. A saved list and a "Download saved as JSON" button sit below it.
- **Export format.** `[{id,title,authors,year,venue,doi,abstract,keywords,similarity:{score,embedding,seeds}}]`.
- **Abstract search.** Shows a spinner during the model call (~5–30 s), a Retry button on error, and server-side validation that the abstract is at least 30 characters. It also displays the query's top facet axes ("Your abstract was read as…") so the model's reading can be checked.
- **Result scope.** Abstract results appear only in a table, not on the canvas, because the design produces only `abstract_results` (tabular). Saving is offered only from the similarity table, as process 6 specifies.

## Verification
- `npm test`: 5 tests pass, covering every tool step plus model-output validation.
- The full pipeline ran on the sample: 175 → 156 venue rows → 127 papers, embedded by both model roles.
- A headless browser walked through every process: filter, lasso, seed, find similar, save, download JSON, and abstract search with a live model call. There were no console errors.

## Did the design remind me of a published system?
Yes. SPECTER plus GloVe embeddings, UMAP projections of a DBLP-derived visualization-paper corpus, seed-based similar-paper search, search by working abstract, lasso on a 2-D map, and a meta view together strongly match **VitaLITy** (Narechania, Karduni, Wesslen & Wall, IEEE VIS 2021), a visual analytics system for literature discovery. I did not consult it. These choices came from my memory of it rather than from the design:
- Restricting the corpus to **visualization/HCI venues** (TVCG, VIS, CGF/EuroVis, CHI, PacificVis) and generating visualization-themed sample papers.
- Treating `[tool_2 extract]` as **adding abstracts and keywords** to DBLP rows, which DBLP lacks.
- Using **UMAP** for `tool_4`; the design says only "translate".
- Tying `[model_1 translate]` to SPECTER-like *document-level* semantics and `model_2` to GloVe-like *word-level* semantics. The design names the embeddings, but the distinction between the roles is my recollection.
- The "**meta view**" as summary tables of counts and attributes beside the scatterplot, and the overall linked layout (table + scatterplot + filters + similarity panel).
- **Seed → similar papers** using similarity to the seed set (centroid cosine), and the **"saved papers" → JSON export** used as the hand-off of a reading list.

The rest were my own defaults: the Claude-based interpretable-axis vectors, the synthetic data, the exact styling, the colour encodings, and the overlay semantics.
