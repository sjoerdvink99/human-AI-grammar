# NOTES — decisions the design did not determine

The design has expressions only: no goal, no system or process descriptions, no
representation descriptions, no references, no images. Everything below was my choice.

## Interpretation
- **Purpose.** I read the system as concept induction for exploring an unstructured text
  dataset: distill → cluster → synthesize → score, then explore by slice.
- **Process triggers.** P1+P2 run when the user clicks "Induce concepts". P3 runs whenever
  state changes (the prevalence is recomputed on every `/api/state`). P4–P12 are user-
  triggered interactions on the same screen. P2's closing `tool_1 select` loops back:
  later rounds sample only documents that no concept matches yet. The loop stops after
  `settings.iterations` rounds (default 2) or when every document is covered.
- **`induction_examples`** = a random sample (fixed seed) of up to 24 documents per round.
- **`concepts_1` in round 1** is empty; it is the accepted concept set in later rounds.
- **`settings`** fields: text column, id column, slice columns, optional focus ("seed")
  text, examples per round, rounds, bullets per doc, concepts per cluster, match
  threshold, model alias per model role, random seed.
- **`concept` record**: id, name, yes/no inclusion criterion ("prompt"), representative
  example doc ids, source bullets (provenance), source type, round, version.
- **`concept_judgments`**: per doc × concept, an A–E Likert answer, one-sentence
  rationale and a verbatim highlight. **`concept_scores`**: A=1, B=.75, C=.5, D=.25,
  E=0. **`concept_matches`**: score ≥ threshold (default 0.75), as 0/1.
- **`slices`**: "All", one per value of each selected metadata column (columns with
  ≤ 12 values), plus user-defined slices. **`slice_filter`** (P4) can be "text contains",
  "column equals", or "matching / not matching concept X".
- **`normalization`** (P5): counts, % of slice, % of concept. Default % of slice.
- **P9 (edit)**: the design ends with an edited view and never writes the edit back into
  `concepts`. I keep the original unchanged and show the edited draft (version +1) beside
  it: match counts, per-slice prevalence, and the documents whose match changed. Users can
  keep it by adding it through the P8 custom-concept form (pre-filled). Same for P10/P11:
  merge/split results are proposals, never added automatically. A "Review & add…" button
  pre-fills the P8 form. P8 is the only step in the design that adds a concept after P2.
- **Model roles**: model_1 (extract, summarize, evaluate) = `haiku` by default for speed;
  model_2 (synthesize) = `sonnet`; model_4 (merge/split) = `sonnet`; all changeable in the
  "Models" section.
- **model_3 (embeddings)**: the brief says to run every model step through the Claude
  CLI, but Claude cannot return embedding vectors. I used a local learned embedding model
  (`Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, downloaded on first use)
  behind `embed()`, with a TF-IDF fallback if it cannot load. This departs from the brief.
- **tool_2 assign (clustering)**: average-linkage agglomerative clustering on cosine
  similarity, target ≈ √(n/2) clusters, clusters with fewer than 2 bullets dropped as noise.
- **Re-running induction** clears all concepts, judgments and concept-based slices.
- **Threshold changes** (P12) re-assign matches from stored scores without new model
  calls. Text/id columns are locked once concepts exist.

## Model prompts (server/pipeline.ts)
- All calls use `--json-schema` structured output, `--tools ""`, and a short system prompt.
- Extract: "extract up to 3 short verbatim quotes…" in batches of 8 docs. Quotes are checked
  to occur verbatim in the doc; if none survive, the first 300 characters are used.
- Summarize: "1–N bullets, each under 15 words, general and self-contained".
- Synthesize: per cluster, numbered statements → up to K concepts with name (2–5 words),
  yes/no criterion, and example statement numbers. Existing concept names are passed in so
  they are not repeated. Duplicate names are dropped in code.
- Evaluate: concept name + criterion + batch of 8 docs → A–E, rationale, highlight.
  Answers are validated against the enum. Missing or invalid judgments count as E with a
  note. Highlights that are not verbatim are dropped.
- Merge / split: concept names + criteria → one broader concept, or 2–4 narrower,
  non-overlapping ones.
- The optional focus text is added to the extract, summarize and synthesize prompts.
- Concurrency: up to 6 parallel CLI calls per step; 2 concepts are scored at once.

## Stack, layout, styling
- Node + Express 5 + TypeScript (run with tsx) backend; React 19 + Vite frontend; no UI
  library; plain CSS; PapaParse for CSV; multer for upload; `node:test` for tests.
- Persistence: one in-memory session, saved to `data/session.json` after each step.
- Long runs are asynchronous; the client polls `/api/state` every 1.5 s and shows the
  current step, a spinner, and an expandable log.
- Layout: left sidebar (dataset & settings, concept list with merge/split/custom,
  threshold slider, round summary); centre matrix (normalization toggle and add-slice
  form above it); right detail panel (concept detail / slice detail / new-concept form /
  merge-split proposals).
- Matrix: rows = concepts, columns = slices; each cell is a circle whose area scales with
  the value, with the value printed underneath. Clicking a row opens the concept detail
  (P6); clicking a column header opens the slice detail (P7). Custom slices have a ×.
- Concept detail: criterion, per-slice prevalence bars, provenance (cluster bullets,
  representative examples with their quotes), document table sorted by score with
  highlighted evidence and rationale (matching only, or all).
- Slice detail: per-concept prevalence bars, documents with matched-concept chips, and a
  filter by concept.
- Sample dataset: 48 fictional community comments on a park redesign, with
  `neighborhood` and `age_group` columns. I wrote it.

## Verification
- `npm run typecheck`, `npm test` (7 tests of the tool steps), `npm run build` all pass.
- Ran the full pipeline on the sample against the real CLI: 24 examples → 44 bullets →
  MiniLM embeddings → 4 clusters → 8 concepts → 384 judgments in ~2 min. Round 2 stopped
  because a broad concept ("Community feedback on public spaces") covered every document.
  This shows a weakness of the coverage-based loop with broad concepts.
- Called P4, P6, P7, P8, P9, P10, P11, P12 through the API with real model calls and
  rendered the UI in headless Chromium. I did not click through the UI by hand.

## Did the design remind me of a published system?
Yes. Its structure (distill quotes → summarize to bullets → embed → cluster → synthesize
concepts → score with a Likert-style judgment → loop on uncovered examples; a concept ×
slice matrix; custom, edited, merged and split concepts; a score threshold) closely
matches **LLooM** (Lam et al., "Concept Induction: Analyzing Unstructured Text with
High-Level Concepts Using LLooM", CHI 2024). I did not look it up. These choices came
from my memory of that system, not from the design:
- naming the steps distill/cluster/synthesize/score, and treating concepts as a name
  plus a natural-language inclusion criterion;
- the A–E scoring scale with a rationale and highlight per judgment, and a threshold on
  the derived score (the 0.75 default);
- choosing uncovered documents ("outliers") as the next round's induction examples;
- the optional "seed" focus term;
- the matrix of concepts × slices drawn as sized circles, with a normalization toggle;
- the different model sizes per role (a cheaper model for distill/score, a stronger one
  for synthesis).
LLooM uses OpenAI models, OpenAI embeddings and HDBSCAN. I used the Claude CLI, local
MiniLM embeddings and agglomerative clustering because of this environment, not to match
the original.
