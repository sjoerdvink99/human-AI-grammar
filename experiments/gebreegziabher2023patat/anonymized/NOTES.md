# NOTES — decisions the design did not determine

The design had **no** goal, description, process descriptions, representation descriptions, references, or images.
It gave only 11 expressions with opaque identifiers (`r1`…`r31`). So everything below except the step structure is my choice.

## Interpretation (the biggest decision)

| Id | My reading |
|---|---|
| r1 artifact tabular | a dataset of text rows (CSV), one text column plus extra columns |
| r2 artifact record | a label schema: task name, description, text column, list of labels |
| r3 label record* | human labels, one per row |
| r4 artifact record* | primitives: stemmed words and bigrams with per-label counts and document frequency |
| r5 / r6 artifact formal* | candidate / selected labeling functions written in a small DSL |
| r7 artifact numeric | label-model weights (one per LF, plus a bias per class) |
| r8 label record* | predicted label, confidence and class probabilities per row |
| r9 selection language* | the matched phrases that support each prediction |
| r10 | LFs the user ticks; r11/r12 are a model trained only on those |
| r13 selection language | a phrase the user highlights in a row |
| r14 selection spatial* | character ranges where an edited LF matches |
| r15 / r16 | one focused LF / the set of rows it covers (a table filter) |
| r17–r21 | LFs remapped to an edited schema, regenerated, reselected, retrained, relabelled |
| r22 instruction categorical | embedding aspect: `tone`, `intent` or `topic` |
| r23 artifact numeric* | an 8-dim vector per row; Claude scores each row on fixed axes for that aspect |
| r24 label record* | k-means cluster per row |
| r25 instruction categorical | LLM labeling mode: zero-shot, few-shot (3 per label), few-shot (all labels) |
| r26 label record* | LLM label + short rationale per row |
| r27 instruction categorical | vote aggregation: majority, unanimous, first-match (or off) |
| r28 / r29 | raw votes of all candidate LFs / one aggregated label per row |
| r30 instruction categorical | sort key: original, most uncertain, unlabelled+uncertain, most confident, disagreement with you, by predicted label |
| r31 artifact tabular | the table reordered |

Other interpretation choices:
- **P1 "human generate" r2**: a form for the schema, filled in after choosing the dataset.
- **P2 loop trigger**: there was no description. Labelling a row reruns process 2 after a 350 ms debounce when "auto-run" is on (the default). The **Run pipeline** button reruns it manually. Each run is kept as a "round" in the Model tab with labelled count, LF counts, coverage and accuracy on your labels.
- Edits from P4, P5 and the "write an LF" box do not rerun P2. They mark the pipeline stale, and the Run button gets a dot. Human-made LFs (sources `span` / `user`) are carried forward into every later candidate set.
- **P3** reads "human select" over r5 + r6 as ticking checkboxes over all candidates. Its predictions appear in a separate column, with accuracy and coverage shown in the LF tab for comparison.
- **P4 label choice** (the design gives no human step to choose a label): one LF is made for each label seen on human-labelled rows that contain the phrase. If there are none, the label of the highlighted row is used (human label, else prediction). If that is missing too, one LF per schema label is made, and `select` later filters out the inaccurate ones.
- **P5** shows matches live while you type, as outlined spans in the table. The edit is committed with "Save LF".
- **P7 "tool_1 assign"** maps old labels to new ones with a per-label mapping chosen in the editor: keep, rename, merge into, or delete. Rows and LFs of deleted labels are dropped. LLM labels and the picked-LF model are cleared after a schema change.
- **P7 generate**: the design has no extract step in P7, so `generate` recomputes primitives internally under the new schema.
- **P9 label set**: P9's state has no r2, so the LLM's label set is the set of labels present in r3. It needs at least two different labels. It labels the first N unlabelled rows (N = 40 by default). Results are display-only; they are never written into r3, because the design has no step that does that.
- **P10** aggregates votes of **all candidate LFs (r5)**, not just the selected ones, as the expression says. Ties under majority show as `(tie)`.
- **P11** sorts the main table rather than showing a second table.

## Model steps

- **model_2 translate** and **model_3 assign** call the Claude Code CLI through `callModel()` (`server/provider.ts`). The flags are `claude -p --output-format json --model $CLAUDE_MODEL (default sonnet) --tools "" --system-prompt … --json-schema …`, with the prompt sent on stdin, `CLAUDECODE` removed from the environment, and a 240 s timeout. The function reads `structured_output` and falls back to the first JSON object in `result`.
- **model_1 train / assign deviates from the instruction "implement every model step with the CLI".** It is a locally trained discriminative label model. Each selected LF has a weight added to its class logit, and each class has a bias. The model is trained by gradient descent on softmax cross-entropy over human-labelled rows, with L2 pulling weights toward 1 (400 iterations, learning rate 0.3, λ = 0.05). Rows where no LF fires are marked "no LF fires". **Why:** the design asks for a *trained* model with numeric weights (r7, r11, r20), retrained on every label in the loop. An LLM call cannot produce trained weights, and 10–30 s per label would break the loop. It is still a learned component, kept separate in `src/core/labelModel.ts`.
- Prompts (in `server/ops.ts`):
  - translate: a system prompt says to score each text from 0 to 1 on every axis in order. The user prompt lists the aspect, the numbered axes, and `[id] text` lines. The schema requires exactly 8 numbers per id.
  - assign: a system prompt describes a careful annotator that gives one label and a rationale of at most 12 words. The user prompt lists the allowed labels, optional examples (`"text" => label`), and `[id] text` lines. The schema puts an `enum` on the labels.
- **Validation where outputs are produced**: unknown ids are dropped. Labels outside the set are dropped, even though the schema's enum should already prevent them. Vectors must have the right length and are clamped to [0, 1]. Missing rows are reported in the UI.
- Batching: 25 rows per translate call and 20 per assign call, 3 calls at a time. The UI shows progress and a Cancel button. Texts are clipped to 600 characters (300 for examples).
- Fixed axes per aspect (`src/shared/llm.ts`) keep vectors from separate batches in one coordinate system.

## Deterministic tools

- LF DSL: `when <cond> -> <label>`, where a condition is built from `word("…")`, `contains("…")` and `regex("…")` with `and` / `or` / `not` / parentheses. All matching ignores case. It has a recursive-descent parser with error positions.
- Primitive extraction: lowercase tokens, a hand-written stop-word list, light suffix stripping (`ies|ing|ed|es|ly|s`), and bigrams.
- Generation: one LF per primitive whose best label has at least 2 labelled occurrences and precision ≥ 0.6. Up to 10 LFs per label are kept, ranked by precision × log(1 + count). Stemmed words become `regex("\bstem\w*")` and bigrams become `word("a b")`.
- Selection: a generated LF needs at least 2 labelled hits, accuracy ≥ 0.7 and coverage ≤ 60%, with at most 40 kept. Human-made LFs are kept unless they have at least 3 labelled hits and accuracy < 0.5.
- Clustering: k-means++ with a fixed seed. k defaults to 4 and is editable (2–12). A 2-D PCA by power iteration is used only for the scatter plot.

## UI, stack, data

- Stack: Vite + React 19 + TypeScript, an Express backend run with tsx, papaparse for CSV, and vitest for tests. A Playwright walkthrough script is in `e2e/`. No UI or chart library: hand-written CSS and an SVG scatter.
- Layout: a top bar (schema pills, row and label counts, auto-run toggle, Run pipeline, New dataset). The main area is the data table, with a toolbar for sort, vote aggregation and LF filter. A right panel of 420 px has tabs: LFs, Model, Explore, LLM labels, Schema. The schema editor opens as a modal.
- Table: text with evidence highlights (yellow) and edited-LF matches (blue outline). Label chips act as toggle buttons. The prediction shows a pill, a confidence bar and a percentage, with a red dashed outline when it disagrees with your label. Columns for the picked-LF model, LF vote, LLM label and cluster appear only once they have data. Rows are paged 60 at a time.
- Colours: a fixed 10-colour palette assigned by label index and applied through a CSS variable per label.
- Persistence: the whole app state is kept in `localStorage`. "New dataset" clears it.
- Sample data: 80 customer-support messages I wrote, with a `channel` column. The sample also pre-fills the schema with billing / shipping / technical / account / praise. Uploaded CSVs start with an empty schema.

## Verification

- `npm test`: 7 tests pass. `npm run build` passes (tsc and vite).
- `e2e/walkthrough.mjs` ran all 11 processes in headless Chromium against the dev servers, including real Claude calls. P9 labelled 10 rows; P8 embedded 80 rows into 4 clusters. Every transformation is reachable.
- Known limitation: keyword LFs from 26 labels cover only about 25–30% of the sample rows. Coverage grows as you label more or add LFs by hand.

## Did the design remind me of a published system?

Yes. Data programming with labeling functions plus a learned label model is the **Snorkel** line of work (Ratner et al., "Snorkel: Rapid Training Data Creation with Weak Supervision", VLDB 2017). Generating LFs automatically from primitives extracted from a small labelled set resembles **Snuba / Reef** (Varma & Ré, 2018). The interactive loop resembles interactive weak-supervision tools: making LFs by highlighting text resembles **Babble Labble**-style or "labeling by demonstration" systems, and the LLM-labelling and embedding-clustering side processes resemble more recent LLM-assisted labeling tools. I did not look anything up.

Choices that came from that knowledge rather than from the design:
- reading r5/r6/r10/r17–r19 (`artifact formal*`) as **labeling functions**, and the whole system as weak supervision;
- reading `[model_1 train]` → `artifact numeric` as a **label model** that weights LFs, and showing per-LF coverage and accuracy;
- r4 as **primitives**, and generate-then-select LFs by accuracy and coverage on a small labelled set (Snuba-like);
- r13 → LF as **"create an LF from highlighted text"**;
- r27 as a **majority-vote baseline** compared with the label model;
- r30 / r31 as an **active-learning-style ranking** (most uncertain first);
- abstention ("no LF fires") as a first-class prediction state.

The concrete DSL, model form, thresholds, prompts, axes, layout, and sample data are my own and come from no specific system.
