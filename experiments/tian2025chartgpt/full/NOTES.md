# NOTES — decisions the design did not determine

The design gives six processes and actor roles. It has **no representation descriptions, no references and no images**, so every item below is my choice.

## Stack and libraries
- **Frontend:** React 19 + TypeScript + Vite. Plain CSS (`src/styles.css`), no component library.
- **Backend:** Express 5 run with `tsx` (no compile step). Long model runs stream progress over Server-Sent Events, consumed with `fetch` + `ReadableStream`.
- **tool_3 (spec & rendering):** Vega-Lite v5 via `vega-embed`, SVG renderer. Specs bind data by name (`data: {name: 'table'}`) and rows are injected at render time, so the specification view stays readable.
- **CSV parsing:** `papaparse`. **Tests:** Vitest (29 tests over the deterministic tool steps). TypeScript strict mode.
- **Code shared** between client and server lives in `shared/`: types, table context, subtask definitions and validation, and spec ↔ config ↔ answers translation.

## Model provider
- One function, `server/model.ts: callModel()`, spawns `claude -p --output-format json --model <alias> --system-prompt … --tools "" --no-session-persistence`. It deletes `CLAUDECODE` from the environment and runs in the OS temp dir so no project CLAUDE.md is picked up. The prompt goes in on stdin. The function has a 120 s timeout, a concurrency limit of 6, and one retry on unparseable JSON.
- **model_1** = `haiku` by default (each generation needs 6 sequential steps of up to 4 parallel calls; about 20 s in total). **model_2** = `sonnet`, because offline rewriting quality matters more than speed. Both can be changed with `MODEL_1` / `MODEL_2`.
- JSON is pulled from the model's text (code fences tolerated) and then validated by code, not by the prompt alone.

## The "fine-tuned" model_1 and its probabilities (largest deviation from the design)
- The CLI has no way to train weights and exposes no token log-probabilities.
- **`model_1 train`** therefore learns an *adapter* instead of real weights. `trained_weights_1` holds IDF term weights over training utterances (the numeric part) plus an exemplar bank of per-subtask targets for each training triplet. At inference, the 3 exemplars nearest to the utterance (cosine over TF-IDF) are added to model_1's prompt as few-shot demonstrations for the current subtask.
- `pretrained_weights_1` = the base model alias with an empty term table.
- **Bootstrap:** when no `data/trained_weights.json` exists, the server runs process 6 once over the original seed triplets, so process 1 works before anyone runs processes 5–6. Training in the UI replaces the active weights straight away.
- **Beam search:** for each step and each beam, model_1 returns up to 3 alternatives with self-reported probabilities. These are normalised over the alternatives it returned, before invalid ones are eliminated, so invalid answers keep their probability mass and lower the path score. Path score = sum of log-probabilities.
- Beam width is 4. The last step keeps 12 paths, so top‑k still has k charts after duplicate charts are removed. k = 3 (the design's default).
- **Process 3 regeneration** is greedy (beam 1, the best valid alternative at each remaining step). If the edited step is the last one (sorting), nothing is regenerated and the chart is just recomposed.

## Data formats (representations)
- **step_answers** = `{columns[1–3], filters[{column, op ∈ == != > >= < <= in, value}], aggregation{op ∈ none/count/sum/mean/median/min/max, field | '*' | null, timeUnit{field, unit ∈ year/yearmonth/month/day} | null}, chartType ∈ bar/line/point/area/arc, encoding{x, y, color}, sort{by ∈ none/x/y, order}}`.
- No top‑N limit, no binning of quantitative fields, and at most one aggregated channel. This keeps answers, configuration and spec translatable in both directions, which the tests check.
- **table_context** = per column: name, inferred type (quantitative/nominal/temporal), distinct count, min/max, and sample values; plus the row count.
- **configuration** = `{mark, x/y/color: {field, type, aggregate, timeUnit}, sort, filters}`. It is richer than step answers: aggregates can go on any channel and types can be overridden.
- **Filters in specs** use Vega-Lite predicates (`equal`, `gt`, `oneOf`, `not`…). Date comparisons use a `toDate(datum["f"]) > toDate("…")` expression that the parser recognises.
- For **arc** charts, x is the slice category (the color channel) and y the slice size (theta).
- **Triplets** = `{id, tableId, utterance, spec (Vega-Lite), source: nvbench|abstract, abstractOf?, round?}`. `dataset_1` is saved to `data/dataset.json` and `trained_weights_1` to `data/trained_weights.json`.
- **nvBench is not available offline.** I wrote 24 nvBench-style explicit triplets (`data/seed/nvbench_triplets.ts`) over three synthetic tables made by a seeded generator (`scripts/make-seed-tables.ts`): sales orders, employees, weekly weather.
- **Train / held-out split** = 80/20 by a hash of the triplet id, so the same triplet always lands on the same side.

## Validation ("tool_2 eliminates invalid candidates")
- Each step's answer is checked against the table context and the earlier answers (`shared/subtasks.ts: SANITIZERS`):
  - columns must exist (matched case-insensitively);
  - order comparisons are not allowed on nominal columns;
  - aggregated fields must be quantitative selected columns;
  - encoding fields must be selected columns, and `*` only with count;
  - the aggregated field must be encoded;
  - arc needs an aggregated measure.
- "pie" is mapped to arc and "scatter" to point.
- The final selection drops incomplete paths and paths that produce the same spec.
- **model_2 output** is checked too: ids must match the sampled triplets, and each utterance must be non-empty and different from the original.

## Layout and interaction
- Two modes in a header nav: **Chart generation** (processes 1–4) and **Dataset & training** (processes 5–6). Both stay mounted, so state survives switching.
- **Chart generation layout:**
  - **Left sidebar:** table picker plus CSV upload, the table context (colored type badges, ranges), and a list of past requests (rounds). Earlier rounds stay viewable; this is the rephrase loop in process 1.
  - **Main column:** request box with "Generate charts" / "Generate again" and Cancel (Cancel covers "the request is abandoned"); a "Stepwise generation" trace that streams each step's beam as pills, with the top path highlighted, and collapses when done; a grid of the 3 candidate cards with joint probability and a one-line summary; then the detail view.
- **Detail view:**
  - Chart on the left, tabs on the right: **Step answers** / **Configuration** / **Specification**.
  - **Versions bar** (v1 Candidate, v2 Edited …, v3 Configured) for comparing and reverting. Editing from an older version discards later versions, like undo history.
  - **Step answers tab:** each of the six steps shows its answer and the model's step probability, with an Edit button. Edit opens an editor that fits the step: column chips, filter rows, aggregation form, chart-type segmented control, x/y/color selects, sort selects. "Apply & regenerate following steps" dashes the later steps and greys out the chart while it streams the regenerated answers.
  - **Configuration tab:** edits re-render live with no model call. The first edit creates a "Configured" version and later edits update it in place.
  - **Specification tab:** read-only JSON with light syntax highlighting and a copy button.
- **Dataset & training** is a numbered wizard. Each stage card shows its grammar actor/operation (e.g. `human_1 evaluate → human_1 modify → model_2 generate`).
  - **Abstraction prompt:** I wrote a default first prompt that the human edits. The output format is appended by code.
  - **Phrasing feedback** is a free-text note shown next to the revised-prompt editor. It is **not** sent to the model; in the design only the human uses it to modify the prompt. Round 2 is only enabled once feedback has been written.
  - **Consistency judgments:** each combined triplet is shown with its chart, the original utterance and ✓ Consistent / ✗ Remove buttons. A "mark remaining consistent" shortcut is offered. Composing is enabled only when every triplet has been judged.
- **Uploaded CSVs** live only in the browser session. Generation sends only the table context to the server, never the rows.

## Model prompts
- **model_1 system:** "chart-generation model fine-tuned to determine visualization parameters one subtask at a time… answer ONLY the current subtask… JSON only."
- **model_1 user prompt:** table context, the request, previous answers (JSON), learned exemplars for this subtask, the subtask instruction plus its answer template, and the output format `{"alternatives":[{"answer","probability"}]}`. It asks for up to 3 alternatives and to spread probability when the request is ambiguous. Full text: `server/generate.ts: buildSubtaskPrompt`; instructions and templates: `shared/subtasks.ts`.
- **model_2 system:** "rewrite natural-language visualization requests for a training dataset; follow the user's rewriting instructions; JSON only."
- **model_2 user prompt:** the human's abstraction prompt, then each triplet (id, table and columns, original request, chart summary). It runs in batches of 8, in parallel. Output: `[{"id","utterance"}]`.

## Verification performed
- `npm run typecheck`, `npm test` (29 passing) and `npm run build` all succeed.
- Driven in a headless browser against the real CLI:
  - process 1 (generate) → 2 (select) → 3 (add a filter, regenerate; v2) → 4 (change mark to point; v3);
  - processes 5–6 end to end: sample 3, generate, write feedback and a revised prompt, generate round 2, combine, judge, compose, then extract, compose, split and train. The newly trained weights became active.
- Every transformation in the design is reachable in the UI.

## Did the design remind me of a published system?
Yes. It closely matches **ChartGPT** (Tian et al., "ChartGPT: Leveraging LLMs to Generate Charts from Abstract Natural Language", IEEE TVCG 2024). As I remember it, ChartGPT:
- splits chart generation into sequential steps (column selection, filtering, aggregation, chart type, encoding, sorting);
- fine-tunes an open LLM (FLAN-T5) on nvBench augmented with GPT-generated "abstract" utterances;
- uses beam search to return several candidate charts;
- has an interface where users can edit intermediate step answers and regenerate, or edit the chart directly.

I did not look it up. Choices that came from that memory rather than from the design:
- **Vega-Lite as tool_3.** The design only says "visualization specification and rendering system". I am fairly sure the original renders Vega-Lite, and it is also my default.
- **The detail view** with a list of step answers, each editable in place, next to the chart. The design asks for intermediate answers in a detail view but not how they are laid out.
- **The step order** — columns, filters, aggregation, chart type, encoding, sort — is given by process 1's description, so it is not from memory. But the exact *shape* of each answer (one aggregated measure, x/y/color channels, a sort by x or y) is shaped by my memory of nvBench's VQL-style charts.
- **The abstraction prompt** wording ("more natural, vague, incomplete; drop chart type, sort order, exact column names") follows the design's description, with emphasis I recall from that work.

Choices that did **not** come from it, and differ from the original as I remember it:
- the few-shot "adapter" in place of real fine-tuning;
- self-reported probabilities in place of token log-probabilities;
- the synthetic seed tables and triplets;
- the version history;
- the two-mode layout.
