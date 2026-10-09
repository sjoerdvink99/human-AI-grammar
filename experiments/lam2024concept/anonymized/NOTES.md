# NOTES: decisions the design did not determine

`design.json` contains only the 12 grammar expressions. The name ("System X"), goal,
description, process names, process descriptions, `representations`, `references` and
`images` are all empty. Every identifier is opaque (`r1`…`r43`), and the only things the
design specifies are each representation's **role**, its **medium**, the **actors and
operations**, and the **data flow**. So almost everything below is a decision of mine.

## 1. What the system is (meaning of the identifiers)

| id | design type | my interpretation |
|---|---|---|
| r1 | artifact tabular | a dataset of text documents (CSV: `id`, a text column, metadata columns) |
| r2 | instruction record | run settings: focus/seed, text column, docs per round, max new concepts per round, max rounds, match threshold |
| r3 | artifact language* | texts of the batch selected for one induction round |
| r4 | artifact record* | concepts `{id, name, prompt, exampleIds, examples, origin}` |
| r5 | artifact language* | verbatim quotes extracted per document |
| r6 | artifact language* | short bullet summaries per document |
| r7 | artifact language* | flattened bullet list |
| r8 | artifact numeric* | bullet embeddings |
| r9 | label categorical* | cluster id per bullet (−1 = outlier) |
| r10 | artifact record* | newly synthesized concepts |
| r11 | evaluation record* | per (doc, concept): score, rationale, highlight quote |
| r12 | evaluation tabular | doc × concept score table |
| r13 | label tabular | doc × concept binary match (score ≥ threshold) |
| r14 | selection record* | slices (groups of document ids), default "All" |
| r15 / r19 | artifact tabular | concept × slice match counts / normalized values |
| r16 / r20 / r34 / r39 | artifact visual | the concept matrix |
| r17 | instruction record | slice spec: group-by column, filter column and value |
| r18 | instruction categorical | normalization: count / % of slice / % of concept |
| r21 / r22–r25 | selection / artifacts | a selected concept, its record, its matching and non-matching docs, the detail panel |
| r26 / r27–r29 | selection / artifacts | a selected slice, its docs, their scores, the slice panel |
| r30 | artifact record | a concept the user writes (name and criterion prompt) |
| r35 | artifact record | the concept being edited (r35_1 → r35_2) |
| r31–r33, r36–r38 | eval / label | scores, score table and labels for the authored or edited concept |
| r40 / r41 | selection / record | concepts ticked for merging / the merged suggestion |
| r42 / r43 | selection / record* | the concept chosen for splitting / the sub-concept suggestions |

Further interpretation choices:
- **Loop of P2** (`tool_1 select` back to the first state): the next batch is the documents
  that no concept covers. The loop stops after `rounds` rounds (default 2), when no
  uncovered documents remain, or when a round produces no new concepts.
- **P8/P9 "compose → r4_3 + visual"**: adds the authored concept, or replaces the edited
  one, in the concept list and re-renders the matrix.
- **P10/P11 end at r41 / r43**. The design never says the suggestions get committed, so
  they are shown as suggestion cards. "Use in New concept" only pre-fills the P8 form, so
  committing one goes through P8's own `human specify`. No step was added.
- **P12** is a threshold slider. Changing r2.threshold re-runs `tool_1 assign`, and
  nothing is re-scored.
- **Process triggers** (none given): P1+P2 run on the "Run concept induction" button. P3
  runs automatically whenever state changes. P4–P12 run on their own controls.
- **Distinct model roles**: `model_1` (extract, summarize, score) defaults to `haiku`,
  `model_2` (synthesis) to `sonnet`, and `model_4` (merge/split) to `haiku`. Each has its
  own system prompt and its own model setting through env vars.
- **`model_3 translate` (embedding)**: the Claude CLI has no embedding endpoint, so the
  default `embed()` is a **local TF-IDF over hashed unigrams and bigrams**. That is not a
  learned model, which departs from the design's actor. It sits behind one function so a
  real embedding model can be plugged in.
- **`tool_2 assign` (clustering)**: average-linkage agglomerative clustering on cosine
  similarity, with a minimum cluster size of 2. Smaller groups become outliers.
- **Scoring scale**: 0 / 0.25 / 0.5 / 0.75 / 1 (outputs are snapped to the nearest level).
  Default threshold 0.75.
- **Scoring scope**: each concept is scored on **all** rows of r1, because r1 is in the
  state before `evaluate`. Scores are cached per (concept, doc), so unchanged concepts
  carry their scores forward instead of recomputing them. Editing a concept's
  name or prompt forces a full re-score.

## 2. Validation of generative output (`~`)
- Each model reply must be JSON; `extractJson()` tolerates code fences and surrounding
  prose. On a parse or validation failure the call is retried once.
- Extracted quotes (r5) and score highlights must be verbatim substrings of the
  document (case- and punctuation-insensitive). Anything else is dropped.
- Concepts must have a non-empty name (≤ 80 chars) and a prompt. The prompt is coerced
  to end with "?". Duplicate names (normalized) are rejected.
- Document ids in model output that don't match the request are ignored.
- A failed batch logs and carries on. If extraction returns nothing at all, the run
  stops with a visible error.
- Long steps run as background jobs. The UI polls `/api/state` and shows a status pill
  with a spinner, and controls are disabled while a job runs. Merge and split
  suggestions have a "Regenerate" button.

## 3. Model prompts
In `server/prompts.js`: `EXTRACT`, `SUMMARIZE`, `SYNTHESIZE`, `SCORE`, `MERGE`, `SPLIT`.
Each asks for JSON only. Each is built only from the representations in the state before
its operation (for example, `SPLIT` sees only the concept record, including the bullet
examples stored on it at synthesis time). Batching: 8 docs per extract or summarize
call, 10 docs per scoring call (one concept per call), and up to 4 parallel CLI
processes. CLI flags: `-p --output-format json --tools "" --model <alias> --system-prompt …`,
with the prompt on stdin and `cwd` set to the OS temp dir.

## 4. Stack, data and persistence
- Node 20 and Express (the only dependency). The frontend is vanilla ES modules with SVG
  and no build step.
- `public/shared/matrix.js` (slice, compose and normalize) is shared by server and browser.
- State is in memory for a single user. The concept list is versioned
  (`conceptsHistory`, shown under "Concept versions"). "Export session JSON" downloads
  everything.
- CSV upload uses a small RFC-4180 parser. If the file has no `id` column, ids are
  assigned. The text column is `text` if present, otherwise the first long-text column,
  and it can be changed in the settings.
- The sample data is 40 invented transit-rider comments with `neighborhood`, `mode` and
  `month` columns.
- Tests: `node --test`, with a fake provider injected through `setProvider()`.

## 5. Layout, styling and interaction
- Three columns. **Left**: dataset (load sample, upload, preview), induction settings,
  threshold slider, rounds summary, activity log, concept versions, export. **Centre**:
  slice toolbar (group-by, filter), normalization toggle, the matrix, merge button and
  suggestions, and the "New concept" form. **Right**: detail panel.
- Matrix: one row per concept and one column per slice (with `n=`). Each cell has a
  circle whose area grows with the normalized value, plus a count or percentage. A
  checkbox per row selects concepts for merging. Clicking a concept name opens the
  concept panel; clicking a cell opens the concept panel filtered to that slice;
  clicking a column header opens the slice panel.
- Concept panel: name, origin, match count, criterion, the "Induced from" bullets,
  Edit (inline form, then "Save & re-score") and Suggest split. Matches are sorted by
  score, with a score badge, the highlight quote marked in the text, the rationale, and
  the r5 quote chips. Non-matches are collapsed.
- Slice panel: the slice's documents, each with a row of small squares (one per concept)
  coloured by score and outlined when the doc matches.
- Visuals: neutral light theme, blue accent, system font. Small `rN`/`Pn` tags label the
  UI parts so they can be traced back to the design.

## 6. Did the design remind me of a published system?

**Yes: LLooM** (Lam et al., *Concept Induction: Analyzing Unstructured Text with
High-Level Concepts Using LLooM*, CHI 2024) and its "LLooM Workbench" notebook UI. The
pipeline shape matches it closely: extract → generate → compose → embed (`translate` to
numeric) → cluster (`assign` categorical) → synthesize concepts with a second model →
score with the first model → threshold → loop on uncovered documents. So do the
workbench processes: a concept × slice matrix, slicing, normalization, concept and slice
drill-downs, adding and editing concepts, and model-based merge and split.

Because the design is fully anonymized, much of the meaning I gave it comes from that
recognition and not from the design itself:
- reading r1 as a **text-document dataset** and r4 as **"concepts" with a name plus a
  natural-language criterion prompt**;
- naming the P2 steps distill-filter (verbatim quote extraction), distill-summarize
  (bullets), cluster and synthesize. Using verbatim quotes, short bullets and a separate
  stronger model for synthesis also comes from LLooM;
- scoring each document per concept with a **score, rationale and highlight quote**, on a
  0–1 scale in quarter steps, with a threshold for binary labels;
- the **loop condition**: re-running induction on outlier documents that no concept
  covers;
- reading r14 as **slices** and r16 as a **concept × slice matrix with size-encoded
  cells**, and offering **normalization** as the categorical instruction r18;
- reading P10/P11 as **merge** and **split** of concepts, and P12 as changing the score
  **threshold**;
- the optional **seed/focus** term in r2.

Choices that are mine and not LLooM's (as far as I recall): the vanilla web stack and
three-column layout, TF-IDF embeddings instead of a learned embedding model,
agglomerative clustering instead of HDBSCAN, the batching and prompt wording, the
suggestion cards that pre-fill the new-concept form, the versioned concept history, and
the sample dataset.
