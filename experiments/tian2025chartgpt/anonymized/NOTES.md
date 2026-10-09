# NOTES — decisions the design did not determine

The design gives six process expressions and nothing else. It has no goal, no system or process
descriptions, no representation descriptions, no references and no images. Identifiers are
opaque (`r1` … `r31`). So **what the system is for** is itself an undetermined decision. Everything
below is my choice.

## Interpretation (meaning of the representations)

| id | design type | what I chose it to be |
|---|---|---|
| r1 | artifact tabular | a data table (CSV), shared by processes 1, 3 and 4 |
| r2 | artifact numeric | the trained parameters of `model_1` (output of P6, input of P1/P3) |
| r3 | artifact record | table metadata: column names, inferred types, ranges, example values |
| r4 | instruction language | the analyst's natural-language chart request |
| r5_1…r5_6 | artifact record* | partial chart "step records", one version per step: columns → filters → aggregate → mark → encoding → sort |
| r6 | artifact record* | candidates that are complete, valid, compilable and distinct |
| r7 | artifact formal* | Vega-Lite specifications |
| r8 / r10 | artifact visual | rendered charts (SVG) |
| r9 | selection categorical | which gallery chart was picked |
| r11 | artifact record | that chart's step record |
| r12 | artifact formal | that chart's Vega-Lite spec |
| r13 | selection categorical | which of the six steps is being edited |
| r14 | artifact record | the step record cut after the edited step |
| r15_* | artifact record | the record while `model_1` rebuilds the later steps |
| r16 | artifact record | a channel-oriented property record (mark, title, height, per-channel field/type/aggregate/sort, filters) |
| r17 | artifact record* | a pool of 13 seed chart records over the sample tables (hand-written, `data/seed_pool.json`) |
| r18 | artifact record* | the seeds the developer picked |
| r19 | instruction language | the developer's instruction to the generator model |
| r20 / r22 | artifact record* | generated (request, chart) pairs, rounds 1 and 2 |
| r21 | evaluation language | the developer's free-text feedback on round 1 |
| r23 | artifact record* | union of both rounds with duplicates removed |
| r24 | evaluation categorical* | accept/reject per pair |
| r25 | artifact record* | accepted pairs |
| r26 | artifact record* | the training set (query, table, step record), stored and accumulated |
| r27 | instruction formal | the training configuration as JSON (steps, min query words, max pairs per step, holdout fraction, seed) |
| r28 | artifact numeric | the base "weights" (`data/model/base.json`, empty) |
| r29 | artifact record* | per-step examples: (request, previous steps) → next step |
| r30 | artifact record* | the same as prompt/completion text pairs |
| r31 | artifact record* | pairs kept by the config (step filter, query length, per-step cap, record-level holdout) |

`human_1` is a developer (training tab) and `human_2` an analyst (workspace). `tool_1` is
training-data tooling, `tool_2` chart-record tooling, `tool_3` the renderer.

## Step semantics and model behaviour

- **The six chart steps and their order** (columns, filters, aggregate, mark, encoding, sort) come
  from me. The design only says "select, then expand five times". I matched the five expansions to five steps.
- **Branching**: `select` returns 1–3 column sets. Each `expand` may branch every candidate into up to 2
  options. The candidate set is capped at 6 and interleaved so that each reading survives. In P3 the
  model gives 1 option per step.
- **P3 expand count**: the design shows four expansions after the edit. I rebuild *every* step after
  the edited one (0–5 calls), so the number depends on which step was edited. Four expansions match
  an edit to the `filters` step.
- **Sort semantics**: `{channel, order}`, where the channel is the axis whose values set the order. I
  changed this once during testing, after `model_2` read an ambiguous seed as "reverse alphabetical".
- **Validation in code** (`server/steps.js`): unknown columns, aggregation of non-numeric columns,
  channels that use unselected columns, arc without theta, line/area without both axes, and sort on an
  unencoded channel are all rejected. `tool_2 select` also compiles each spec with Vega-Lite and
  removes duplicates by spec.
- **Model calls**: one Claude CLI process per operation, with structured output (`--json-schema`),
  `--tools ""`, `--no-session-persistence`, and the cwd set to the OS temp dir. `model_1` defaults to
  `haiku` for speed (6 sequential calls ≈ 25–30 s). `model_2` defaults to `sonnet`. Both can be overridden with env vars.
- **Prompts**: `model_1` has one system prompt that defines the step record, and one prompt template
  per operation (`select` and `expand`). The `expand` template adds step-specific guidance (`STEP_GUIDE`)
  and up to 3 retrieved training examples for that step. `model_2` has its own system prompt. Its
  default instruction asks for 3 phrasings per chart (casual, precise, goal-oriented).
- **"Training"**: the CLI cannot be fine-tuned. `model_1 train` therefore builds a TF-IDF index over
  the selected pairs (idf weights + normalised sparse vectors = numeric `r2`). At inference time
  `model_1` retrieves the nearest pairs per step and uses them as few-shot examples. This is the largest
  departure from what the design implies, where `train` probably means weight updates.
- **Holdout**: `selectPairs` holds out whole records by the configured fraction and only reports the
  count. The design has no evaluation step, so I added none.

## Interaction details

- Process 1 runs as separate HTTP calls driven by the browser, so a progress strip shows every
  step with its candidate count. A collapsible panel shows every intermediate `r5_k`.
- Loop (P1 last step → r4): the analyst edits the request and presses *Generate charts* again. Earlier
  rounds stay in a *History* menu and can be reopened.
- Process 2 opens a right-hand detail panel. P3 (*Steps*), P4 (*Properties*) and the spec view (*Spec*)
  are sub-tabs. Each P3/P4 result becomes a new version chip (v1, v2, …), so earlier versions can be
  compared or restored. After a P4 edit the step record is no longer in sync with the spec, and the UI
  says so.
- Process 5 cards unlock in order (generate → feedback → review). The *Add feedback to the instruction*
  button only appends the feedback text. The developer still edits the instruction (human `modify`).
  All merged items start as *accepted*. *Keep accepted* appends to the stored training set and removes duplicates.
- Process 6 saves the config, runs extract → compose → select → train in one call, and shows counts
  as bars (r26, r29, r30, r31) plus examples per step in the new r2. A header badge shows which r2 is loaded.

## Data, stack and styling

- Stack: Node + Express, a vanilla ES-module frontend with no build step, Vega-Lite 5 + vega-embed
  (served from node_modules), papaparse for CSV, `node:test` for tests, and a deterministic mock model for tests.
- Persistence: JSON files under `data/` (uploads, `train/r26.json`, `model/r2.json`). No database.
- Sample data: three synthetic tables (sales, weather, movies) made by `scripts/make-samples.js`.
  Users can upload their own CSV.
- Type inference: all numbers → quantitative, ISO dates → temporal, everything else → nominal.
- Specs load data by URL (`/api/tables/:id/rows`) instead of inlining rows, which keeps the spec view readable.
- Look: light theme, blue accent, three columns (data | request + gallery | detail), cards, and
  coloured type badges (Q/N/T).

## Verification

- `npm test`: 10 passing tests (metadata extraction, validation, seed validity, prefix extraction,
  spec↔property round trip, the P6 pipeline, merge de-duplication, and P1 with the mock model).
- `scripts/e2e.cjs` ran all six processes in headless Chrome against the real Claude CLI: P1 produced
  3–4 charts, P3 produced a new version after a mark edit, P4 rendered the new title, a second P1
  round appeared in History, P5 produced 6 + 6 requests and added 11 to the training set, and P6 trained
  r2 with 60 examples. There were no page errors apart from a favicon 404, which is now fixed.
  Every transformation is reachable in the UI.

## Did the design remind me of a published system?

Yes. The structure (an LLM that selects columns and then expands the chart in fixed sub-steps, with
intermediate steps the user can edit and regenerate, plus a pipeline in which another LLM generates
NL queries for existing charts, people filter them, and the step-wise model is fine-tuned on the result)
strongly reminded me of **ChartGPT** (Tian et al., "ChartGPT: Leveraging LLMs to Generate Charts from
Abstract Natural Language", IEEE TVCG 2024). As I remember it, ChartGPT breaks chart generation into
steps such as selecting columns, filtering, aggregating, choosing a chart type, encoding and sorting.
It fine-tunes a small model step by step on a dataset built by having a large LLM write queries for
existing charts, and its interface lets users inspect and change intermediate steps.

Choices that came from that memory rather than from the design:
- Reading the whole system as natural-language-to-chart generation, with r1 = data table and r7/r12 = chart spec.
- The **names and order of the six steps** (columns, filters, aggregate, mark, encoding, sort). The
  design only fixes "1 select + 5 expand".
- Reading P5 as "generate natural-language requests for existing charts" (the reverse of the main
  task) and P6 as step-wise fine-tuning on (request, previous steps) → next step pairs.
- Reading P3 as "edit an intermediate step, regenerate the later ones".

Choices that did **not** come from it, as far as I know: Vega-Lite as the formal language, candidate
branching and the cap, TF-IDF retrieval as a substitute for fine-tuning, the property editor in P4,
version chips, the feedback-then-revise UI in P5, the config fields, sample data, and all visual styling.
I did not look up the paper or any implementation.
