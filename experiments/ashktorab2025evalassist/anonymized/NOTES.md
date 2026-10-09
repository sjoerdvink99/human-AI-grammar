# NOTES — decisions the design did not determine

The design gives only five grammar expressions. It has no goal, no description, no representation
descriptions, no references and no images. Its identifiers are opaque (`r1`…`r40`). **Every** semantic decision
below is therefore mine.

## Interpretation of the system
- **Overall reading**: an LLM-as-judge workbench. Processes 1/2 calibrate an evaluator against human labels,
  processes 3/4 deploy it on a table, and process 5 is a template gallery. I based this on the following
  structure. A human specifies an instruction record and assigns labels to text items. Model judgments are then
  turned into labels by a `tool select` over numeric scores. A `tool evaluate` produces a table that sits next to
  the human labels. A loop returns to the human's inputs. Finally the instruction record (r3/r18) is reused on a
  tabular artifact.
- **P1 vs P2**: they differ only in r4 `label categorical` vs r19 `label numeric`. I read P1 as a classification
  evaluator and P2 as a numeric rating-scale evaluator.
- **r1/r16** (artifact language*): example texts to judge.
- **r2/r17** (artifact record): task context `{task_name, task_description}`. It is included in judge prompts.
  The design never uses r2 downstream except through the compose step, so it is not part of the deployable spec.
- **r3/r18** (instruction record): evaluator spec. Categorical: `{name, criterion, categories[{name, definition}],
  guidelines}`. Numeric: `{name, criterion, scale{min,max}, anchors[{value, description}], guidelines}`. I made
  it self-contained because P3/P4 run it without r2.
- **r4/r19**: one human label per item. Labelling is optional per item, and metrics use only labelled items.
- **r5/r20** (selection categorical): the judge model (haiku / sonnet / opus). Other plausible readings were the
  criterion to test or a subset of items. I picked the model because it is a natural categorical choice that
  feeds the compose step.
- **r6** (instruction record*): one judge prompt per item `{itemId, system, prompt, model}`. **Human labels (r4) are
  deliberately excluded** from it, even though they are in the preceding state. Showing the answer key to the
  judge would defeat the agreement measurement. This is the one place where I did not put "everything in the
  preceding state" into the model context.
- **r7**: free-text chain-of-thought judgment ending in a verdict.
- **r8** (model extract): a one-to-two-sentence rationale distilled from r7.
- **r9/r13** (model evaluate, non-generative): a probability per label for how strongly the judgment supports
  it. Values are normalised in code to sum to 1. For numeric mode the "labels" are the integer scale points, so
  r25/r29 are categorical scale points, matching the design's `label categorical`.
- **r10/r14** (tool select): argmax of the scores. The max probability is kept as "confidence".
- **r11** (tool modify): the r6 prompt rewritten as a verification prompt that includes the first-pass label (r10)
  and rationale (r8). This is a self-verification second pass.
- **r12**: the verification judgment.
- **r15/r30** (tool evaluate → tabular): a per-item table (human, first pass, final, confidence, agree, rationale)
  plus metrics. Categorical: accuracy, first-pass accuracy, Cohen's κ, confusion matrix. Numeric: exact
  agreement, MAE, within ±1, Pearson r.
- **Loop**: after a run, setup is locked for review. "Refine & run again" unlocks it. Every round is stored with a
  snapshot of its inputs and all intermediate outputs. The rounds table lets you view any earlier round or
  restore its setup.
- **P3/P4**: r31/r34 is an uploaded CSV (pasting is also possible), with a user-chosen text column. r32/r35 is a
  "compiled evaluator" JSON record (prompt template, label set, output columns, model, row limit). r33/r36 is the
  input table plus `<name>_label` and `<name>_rationale` columns, with a label-count summary and CSV download.
  - `tool execute` is a deterministic batch runner. Applying an LLM evaluator still needs a model call per batch,
    so the runner sends the compiled template through the same `callModel()` and validates every label against
    the compiled label set. It is a single pass, not the two-pass P1 pipeline, because the design's P3 has no
    model steps. The model is fixed to haiku because r5 is not in P3's state. Rows are capped at 200.
  - Choosing the text column is a small interaction not named in the design.
- **P5**: r37 is a hard-coded library of five templates (3 categorical, 2 numeric), each with a spec and example
  texts. Selecting a card (r38) immediately runs `tool extract`, which shows r39 (spec) and r40 (example texts).
  The design does not connect P5 to P1/P2. I added an "Open in … workbench" button that copies r39 → r3/r18 and
  r40 → r1/r16, after a confirm dialog if the workbench is non-empty. This is a convenience hand-off, not a
  design step.

## Model prompts
- Every prompt asks for a JSON array keyed by item `id`. The output is validated: every id must be present, text
  must be non-empty, and scores must be numeric with a positive sum. Execute labels must be in the label set. One
  retry is made with the validation error appended.
- Items are batched: 6 per call for P1/P2 steps and 8 for P3/P4 execution, with 3 concurrent CLI calls. That is
  one prompt template per operation, applied over a batch rather than one CLI call per item, for speed. The
  exact wording is in `src/pipeline.mjs` and `src/evaluator.mjs`.
- CLI invocation: `claude -p --output-format json --model <m> --tools "" --system-prompt <s>`. The prompt goes
  on stdin, the cwd is the OS temp dir, `CLAUDECODE` is unset, and there is a 180 s timeout.

## Stack, layout, styling
- Node 20 with no dependencies (`node:http`) and a vanilla-JS SPA. Tests use `node:test` with a fake provider.
  "Build" is `node --check` over all sources.
- State lives in the browser's `localStorage`, under one key. The server is stateless: one endpoint per
  transformation, called in order by the frontend so that each step shows its own loading state.
- Layout: top tabs, one per process. The workbench has a left column (task & evaluator form, example texts with
  inline label buttons) and a right column (step list with per-step status, agreement panel, rounds table).
  Disagreeing rows are tinted red. Clicking a row shows r7/r9 and r12/r13 side by side, with probability bars.
- Visual style: neutral light theme, system font, a single blue accent, and green/red for agree/disagree.
- Item ids are auto-generated (`t1`, `t2`, …). Texts are added by pasting one per line.

## Verification performed
- `npm run build` and `npm test` (8 tests) pass.
- I ran a live end-to-end run through the HTTP API with the real CLI (haiku) for P1 (toxicity template), P2
  (helpfulness template) and P3 (2-row CSV). All steps returned valid output, taking about 4–12 s per model step.
- I drove the frontend headlessly with jsdom: P5 select → extract → open in workbench → assign labels → run all
  10 steps → expand a row → "Refine & run again" → P3 view. There were no script errors. The P4 and P2 views use
  the same code with `mode: 'numeric'`, and their backend was exercised live. No real browser was available, so
  I have not checked the visual rendering by eye.

## Did the design remind me of a published system?
Yes, loosely. A workbench where you write criteria, grade a few outputs by hand, have an LLM grade the same
outputs, measure agreement and iterate resembles **EvalGen** ("Who Validates the Validators?", Shankar et al.,
UIST 2024). It also resembles LLM-judge prototyping tools such as **EvalLM** (Kim et al., CHI 2024) and
ChainForge. The two-pass generate → extract → score → select → modify → regenerate chain also reminded me of
self-verification / self-consistency prompting for LLM judges. I could not identify one specific system from the
structure, and I did not look one up.

Choices that came from that background knowledge rather than from the design:
- Reading the whole design as an *LLM-evaluator calibration* tool. This is the biggest one, and it is shaped by
  EvalGen/EvalLM.
- Using human labels as ground truth that the judge must not see, and reporting agreement, Cohen's κ, a
  confusion matrix and MAE/correlation (standard in judge-alignment work).
- Treating r9/r13 as per-label probabilities and r10/r14 as their argmax. This is a common way to get calibrated
  verdicts from LLM judges.
- Treating the second generate pass as a verification of the first pass using the extracted rationale.
- Treating P3/P4 as "export/deploy the validated evaluator to a dataset", and P5 as a template gallery of common
  criteria (toxicity, intent, faithfulness, helpfulness, readability).
