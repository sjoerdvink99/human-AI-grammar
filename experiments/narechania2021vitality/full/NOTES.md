# NOTES — decisions the design did not determine

## Stack and libraries
- **Backend**: Python + FastAPI + uvicorn, managed with uv. The design calls tool_1 and tool_3 "Python" modules, so I used Python. numpy for vectors, `umap-learn` for tool_4, httpx for scraping, pytest for tests.
- **Frontend**: React 19 + TypeScript + Vite 6, with vitest for tests. No UI or chart library: the scatterplot is a hand-written `<canvas>` with a custom lasso. Vite was pinned to 6 because Vite 8 / rolldown does not start on the installed Node 20.17.
- **Document database**: SQLite (`data/corpus.db`). **Vector index**: an in-memory brute-force numpy index (`store.VectorIndex`). At 320 papers an ANN library adds nothing.
- **Model provider**: a single function, `app/llm.py:complete_json`. It runs `claude -p <prompt> --output-format json --model $CLAUDE_MODEL --system-prompt …` without `CLAUDECODE`, from an empty temp directory so no project context is loaded. It parses `result` as JSON (code fences tolerated) and retries twice. The default model is `sonnet`.

## Data
- **dblp_records**: dblp's search API and per-venue pages returned an anti-bot challenge to automated clients, and the full XML dump is 1.1 GB. So `prepare.py` supports both sources. `--dblp-xml` streams a dump. The default builds dblp-shaped rows (`key, title, authors, venue, year, doi`) from the OpenAlex works API, with no abstracts at that stage. The shipped corpus came from OpenAlex.
- **Venues and years** (tool_1): IEEE TVCG and Computer Graphics Forum, 2020–2023, using dblp's venue abbreviations. tool_1 also drops front matter (prefaces, editorials, errata) and rows without a DOI or authors. The corpus is capped at 40 papers per venue-year, taking the most cited first. That gives 320 papers. I kept it small because every embedding is an LLM call; the pipeline made 24 calls.
- **tool_2 (scraping)**: abstracts and keywords are fetched by DOI from OpenAlex, 50 DOIs per request. The abstract is rebuilt from OpenAlex's inverted index. If a paper has no keywords, its top 3 OpenAlex topics are used instead. I did not scrape publisher pages.
- **tool_3 (cleaning)**: unescapes HTML, strips tags, collapses whitespace and removes an "Abstract:" prefix. It drops abstracts shorter than 50 words and deduplicates on normalised title. Keywords are lowercased, authors' dblp disambiguation numbers are removed, and papers get sequential integer ids.
- Every pipeline stage writes a file in `data/` and is skipped on a re-run unless named in `--force`.

## Model steps (the largest liberty)
The design names a transformer document-embedding model (model_1, "specter") and a word-embedding model (model_2, "glove"). The only model available was a text LLM reached through the CLI, so both are **facet embeddings**:
- A fixed list of 36 research facets for visualization, graphics and HCI is defined in `embed.FACETS`.
- **model_1**: the system prompt casts the model as "a document embedding model for scientific papers". It gets 20 papers per call (title + abstract) and returns `{paper_id: [36 ints 0–9]}`. Outputs are validated (right ids, exact length, numeric, clipped to 0–9). Invalid or missing items are retried up to twice more and then fall back to a zero vector, which happened 0 times.
- **model_2**: a separate system prompt ("word embedding model… generic words get all zeros") rates the 600 most document-frequent content words (df ≥ 3, ≤ 50 % of documents, stopwords removed), 80 words per call. A document vector is the mean of its in-vocabulary tokens' vectors, like averaged GloVe vectors. Word vectors are saved in `data/word_vectors.json`.
- **Similarity**: embeddings are centred on the corpus mean and L2-normalised, and scores are cosine similarity. In "2-D projection" mode the score is `1/(1+euclidean distance)` in the UMAP unit square. With several seeds the query is the average of the seeds' raw vectors or 2-D positions, and seeds are excluded from the results.
- **Process 4** embeds the query with exactly the model_1 prompt, as a batch of one, and always searches the specter n-D space with k = 25. The design gives this process no settings. The request is rejected if the abstract has fewer than 10 words; this is checked both in the UI and on the server. If the model returns an all-zero vector, the server answers with an error.
- **tool_4**: UMAP (n_neighbors 15, min_dist 0.1, cosine, seed 42) on the centred vectors, rescaled to [0, 1]².

## Layout and interaction
- Three columns. **Left**: meta view, with bar lists for Venues, Years, top-18 Keywords and top-14 Authors. A dark bar shows visible papers and a light bar shows the total; clicking a bar toggles that filter. **Centre**: a filter bar (free-text search, year range, removable chips), then the scatterplot, a selection bar, and the collection table. **Right**: tabs for "Similar to seeds", "Similar to my abstract" and "Saved (n)".
- **Filters** use AND within and across fields, and the text search must match every term as a substring of title, abstract, authors or keywords. Papers that fail the filters stay in the scatterplot but fade out, and they disappear from the table.
- A toggle above the scatterplot chooses which projection is shown. It shares state with the embedding-method setting of the similarity search, so the plot always shows the space being searched. Points are coloured by venue.
- **Canvas selection**: click a point, drag a lasso, or hold shift to add to the selection; clicking empty space clears it. Selected points get an orange ring. Selected rows move to the top of the table and are highlighted, and there is an optional "only selected" view. The selection can be turned into seeds or saved.
- **Seeds** are toggled with ◎ in the collection table or added from a canvas selection, and appear as black rings on the plot. Results are coloured blue, with size and opacity scaled by score, and all other points fade. A checkbox hides the result highlighting.
- **Repeat searches**: every seed search is kept in a dropdown ("Search n: …") so earlier rounds can be revisited. The abstract form stays editable, and its button reads "Search again" after the first run; only the latest abstract result is kept.
- Clicking a title expands the abstract, full author list, keywords and DOI link.
- **Saved papers** are kept in `localStorage`. They can be saved from seed-search results (including "save all"), from the abstract results, from the collection table, and from a canvas selection. The abstract results are an extension: the design's process 6 only names the similarity table.
- **Export**: `POST /api/export` returns a JSON array of `{title, authors, venue, year, doi, abstract, keywords}`. The browser downloads it as `saved_papers.json` and also shows it in a collapsible preview.
- Styling is plain CSS: neutral slate greys, blue for actions and search results, orange for selection, 13 px system font.

## Verification
- Backend: 5 pytest tests (tool_1, tool_3, output validation, word-vector averaging, tool_6 ranking). Frontend: 4 vitest tests (filtering, counts, lasso hit-test). `tsc -b` and `vite build` pass.
- An end-to-end run in headless Chromium (Playwright) went through filter → lasso → use as seeds → search → save → export download → abstract search with a live model call (about 9 s). All 24 transformations were reachable.

## Did the design remind me of a published system?
Yes. The design closely matches **VitaLITy** (Narechania, Karduni, Wesslen & Wall, IEEE VIS 2021, "VitaLITy: Promoting Serendipitous Discovery of Academic Literature with Transformers & Visual Analytics"). That system uses SPECTER and GloVe embeddings with UMAP projections, a "glove"/"specter" toggle, nD-versus-2D similarity search, a working-abstract search, a "Saved Papers" cart with JSON export, and a corpus of visualization papers built from dblp plus scraped abstracts. The identifiers `specter_embeddings` and `glove_embeddings` and the phrase "Saved Papers cart" in the design point there too.

Choices I made from that knowledge rather than from the design:
- reading the "search dimensionality" setting as **full n-D embedding versus 2-D projection** (the design only says "search dimensionality");
- **UMAP** as the dimensionality-reduction algorithm;
- a **visualization / graphics venue** corpus (TVCG, CGF) rather than another field;
- the three-part layout of a meta view with clickable attribute summaries, a central table plus scatterplot, and side panels for the similarity searches and saved papers, though I did not try to reproduce its look;
- the "Saved (n)" naming.

I did not consult the original system, its code, or its paper while building. The facet-based LLM embeddings, the OpenAlex data source, the search history dropdown, and all visual styling are my own and do not reflect VitaLITy.
