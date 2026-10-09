# NOTES — decisions the design did not determine

The design gives only six expressions: no name, goal, descriptions, representation contents,
references or images. Everything below was my choice.

## Interpretation of the system

- **What the identifiers mean.** I read it as natural-language-to-visualization: `utterance` is a chart
  request about `table`; model_1 answers a fixed sequence of sub-tasks; `candidate_paths` are beams of
  partial answers; `specifications` are Vega-Lite; `nvbench_triplets` are (utterance, table, visualization
  query) triplets in the style of the nvBench benchmark.
- **The six sub-tasks.** One `select` followed by five `expand` steps means six steps. I chose:
  1 columns (the `select`), 2 filter, 3 group & aggregate, 4 sort & limit, 5 chart type, 6 encoding.
  The order and contents are mine.
- **Beam search.** `model_1 select/expand` produces collections. I implemented beam search: one model
  call per step covering all beams, up to 3 candidates per beam each with a self-reported confidence,
  path score = sum of log confidences, beam width 3 (9 at the last step). `tool_2 select` keeps the top 4
  paths that compose to distinct, valid specs.
- **Process 3 length.** The expression has 4 `expand` steps after editing (as if step 2 was edited). I
  implemented the general case: regenerate every step after the edited one, greedily (beam width 1).
  Editing the last step regenerates nothing and only recomposes.
- **Process 4 input.** The design starts it from `specification_2` (after regeneration). The panel is
  available for whichever version is current, including the version picked straight from the gallery.
- **Versions.** chart_1 / chart_2 / chart_3 are shown as v1, v2, v3… chips on the selected chart; you can
  go back to any of them. Configuration edits update one "configured" version in place instead of making a
  version per keystroke.
- **Loop in process 1** (`human_2 modify` back to the utterance): the request box stays editable, and
  "Run again" starts a new round. Earlier rounds stay as chips above the results.
- **`human_1` vs `human_2`.** Two roles (curator, analyst) as two tabs of one app. There is no user
  management.
- **`trained_weights` / `model_1 train`.** The CLI cannot fine-tune a model. "Training" is deterministic:
  it fits TF-IDF weights (the numeric part) over the training examples' utterances and stores the
  examples. At inference, model_1 gets the 3 nearest examples of the current step as in-context
  demonstrations. `pretrained_weights` is the base model id with an empty example bank (zero-shot). This
  is the largest departure from what the design implies.
- **Where the dataset starts.** Before anything is curated, `dataset_1` falls back to the raw bundled
  nvBench-style triplets (marked "seed"), so the Train tab works on first launch. Until you click Train,
  model_1 runs zero-shot.
- **`nvbench_triplets`.** No nvBench copy was available offline, so I wrote 20 nvBench-style triplets over
  three generated tables (cars, sales, employees). The tables come from a deterministic generator
  (`scripts/make-sample-data.ts`), not real data.
- **`answer_templates`** (formal): a JSON file of regexes and value maps that read each sub-task answer
  from the VQL-like query (`data/answer_templates.json`). The Train tab shows it.
- **`tool_1 select` training examples**: drops duplicates and empty utterances. Triplets whose query cannot
  be parsed or does not fit the table schema are already dropped at extract.
- **Process 5 details.** I prefill the revised prompt with the first prompt plus the feedback, and you can
  edit it. The second generation is told to avoid the utterances it already wrote. Combining removes
  duplicates by normalized text. The saved dataset is the sampled originals plus the abstract triplets
  judged consistent. There is a "Mark all consistent" shortcut.

## Data formats

- Step answers are typed JSON records (`shared/types.ts`). Every model or human answer is validated in
  `validateStep()` against the fields available at that point. After step 1, only the selected columns
  remain. After aggregation, only the group-by fields and the aggregate output remain. Invalid model
  answers are dropped, and if none survive the call is retried once with the error.
- Specs are Vega-Lite v5 with `data: {name: "table"}`. Rows are bound at render time. Limits use a
  `window` row_number plus a filter, and sorting is applied to the discrete axis.
- Configuration record: title, mark, x/y/color/theta (field + type), x sort, color scheme, width, height,
  plus the spec's transforms carried along read-only.
- Column types are inferred as quantitative / nominal / temporal (ISO dates).

## Model prompts

- **model_1** (`MODEL_1`, default `haiku`): system prompt "step-by-step chart generator, JSON only". Each
  step prompt contains the operation (select/expand), the table context (types, distinct counts, ranges,
  sample values), the utterance, the retrieved worked examples, the JSON schema of the step, and each
  beam's previous steps with its available fields. Output: `{"paths":[{"path":i,"candidates":[{"answer",
  "confidence"}]}]}`.
- **model_2** (`MODEL_2`, default `sonnet`): system prompt "dataset writer, keep requests answerable by
  the same chart". The user prompt is the abstraction prompt (default text in `server/curate.ts`), plus
  each item's table columns, original utterance and query. Output: `{"items":[{"id","utterances":[…]}]}`.
- Provider: `callModel()` in `server/llm.ts` spawns `claude -p --output-format json --model …
  --append-system-prompt … --tools ""` with `CLAUDECODE` removed, cwd = tmp dir, prompt on stdin.

## Libraries, layout, styling

- Node 20, Express + tsx (backend), React 18 + Vite + TypeScript (frontend), vega / vega-lite /
  vega-embed (rendering), papaparse (CSV), vitest (tests), playwright (walkthrough script). No state
  library and no database: plain React state and JSON files.
- Layout: three tabs (Explore / Curate dataset / Train model). Explore has three columns: table panel
  (picker, CSV upload, typed columns, preview) | request box, round chips, a live "step-by-step search"
  strip showing each step's alternatives with probability bars, and a chart gallery | selected chart
  with version chips, the steps editor and the configuration form.
- Step editors: checkboxes for columns, segmented buttons for chart type, JSON text for filter,
  aggregate, sort and encoding.
- Styling: hand-written CSS, light theme, one blue accent, type badges Q/N/O/T.
- Streaming: NDJSON over fetch, so each beam step appears as soon as it finishes. Cancel aborts the
  request.

## Did the design remind me of a published system?

Yes. Given the step decomposition, nvBench triplets, LLM abstraction of utterances with human
verification, fine-tuning, and editing a step and regenerating the rest, I strongly suspect it is
**ChartGPT** (Tian et al., "ChartGPT: Leveraging LLMs to Generate Charts from Abstract Natural
Language", IEEE TVCG 2024). As I remember it, ChartGPT fine-tunes FLAN-T5 on an nvBench-derived
dataset whose utterances GPT-3 rewrote to be more abstract, decomposes chart generation into step-wise
sub-tasks with beam search, and offers an interface where users inspect and edit intermediate steps
and adjust chart settings.

Choices influenced by that memory rather than by the design:

- Reading `nvbench_triplets` as nvBench and writing nvBench-style VQL queries ("Visualize BAR SELECT … ").
- The kind of sub-tasks (columns, filter, aggregate, sort, chart type, encoding), though I picked the
  exact list and order myself and don't claim it matches the paper.
- Using beam search with path probabilities for the `select/expand` chain, and showing the step
  alternatives in the UI.
- Framing model_2's job as making utterances more abstract, and the default abstraction prompt (the
  design's identifiers `abstraction_prompt` and `abstract_triplets` also point this way).
- Showing step answers next to the chart and letting the user edit one step to regenerate the rest
  (the design's processes 2–3 describe this too; the memory only shaped the presentation).

I did not look up the paper or any code. The retrieval-based stand-in for fine-tuning, the layout, the
prompts, the configuration panel's fields and all styling are my own.
