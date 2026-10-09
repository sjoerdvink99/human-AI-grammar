# NOTES — decisions the design did not determine

The design has expressions for 10 processes and nothing else: no name beyond "System X", no goal,
no descriptions of the system or its processes, no representation descriptions, no references, no images.
So everything below the level of "which representations exist and which actor turns them into which"
is my choice.

## Interpretation of the domain
- **What the system is for**: from the identifiers (`pipeline_pairs`, `code_assertions`, `grader_prompts`,
  `false_failure_threshold`, `alignment_metrics`, `confusion_matrices`), I read it as a tool for building
  evaluation assertions for an LLM pipeline and aligning them with human grades.
- **prompt**: the pipeline's prompt template, not a request to this app.
- **pipeline_pairs**: `{id, input, output}` strings. Imported as JSON (`{prompt, pairs}` or a bare array) or CSV (`id,input,output`).
- **preliminary_grades / human_grades**: `{grade: 'good'|'bad', note}` per pair. Binary grades with an optional note.
  `human_grades` = preliminary grades merged with grades given in process 6. I don't recompute them; process 6 adds to them.
- **criteria**: `{id, name, description, implementation: 'code'|'llm'}`. `implementation` is the field `tool_2 select` uses to split criteria into `code_criteria` and `llm_criteria`. The design only implies that split.
- **code_assertions**: JavaScript source that defines `function assert(input, output, prompt) → boolean` (true = pass).
- **grader_prompts**: judge instructions that answer PASS/FAIL.
- **code_results / llm_results / evaluation_results**: long-format rows `{assertionId, pairId, pass, detail}`.
- **assertion_selectivities**: pass rate of each candidate over all pairs.
- **output_confidences**: estimated probability that an output is bad = the share of candidate assertions that fail it, each weighted by its alignment (0.5 weight before any grades exist).
- **assertion_alignments**: coverage (bad outputs failed / bad outputs), false failure rate (good outputs failed / good outputs), and alignment = harmonic mean of coverage and (1 − FFR).
- **false_failure_threshold**: the maximum FFR a candidate may have and still be selected; the default is 0.2.
- **selected_assertions**: per criterion, the candidate with the highest alignment among those with FFR ≤ threshold; criteria with no qualifying candidate get none, and the app warns about them.
- **alignment_metrics**: the same metrics for the whole selected set, where an output fails if any selected assertion fails it.
- **confusion_matrices**: per selected assertion, human bad/good × assertion fail/pass.
- **alignment_report**: an SVG generated on the server (headline numbers, coverage and FFR bars, confusion matrices).
- **run_request** (categorical): `all | ungraded | graded`, the outputs the run covers.
- **evaluation_table**: one row per pair, one column per selected assertion, an overall pass/fail and the human grade. CSV export.
- **criteria versions**: every save is kept in `criteria_history` with a version number and the process that made it (version 2 = first commit, matching `criteria_2`; later refinements are 3, 4, …).

## Process triggers and connections
- Every process starts from a button the user clicks. No process runs on its own, except that the tool steps in processes 2, 6 and 8 (select next pair, evaluate metrics, render the report) are recomputed whenever the state changes, because they are deterministic.
- Process 2's loop ends when the user moves on or all pairs are graded.
- Process 6's loop: after each grade, `tool_1 evaluate` runs again and the next sample is picked. The sampling strategy alternates between the ungraded output most likely bad and the one most likely good.
- Process 1's "human modify" adds the kept suggestions to the existing criteria rather than replacing them.
- Processes 4 and 5 replace all earlier candidates of their kind, and clear `selected_assertions`.
- Process 10 saves a new criteria version. It does not regenerate assertions automatically; the user goes back to the Assertions tab. Candidates for criteria that were kept (same id) stay valid.
- Process 9 uses `model_3`'s grader setup for the LLM assertions it runs.

## Model prompts (all in `server/ops.js`, called through `server/model.js#callModel`)
- **model_1 generate**: system "help developers write evaluation criteria…", user prompt with the pipeline prompt, up to 25 pairs with grades and notes, asking for 4–8 criteria with name / one-sentence description / code-or-llm. JSON schema enforced through `--json-schema`; the output is validated again on the server.
- **model_2 generate (code)**: asks for 2 variants per code criterion, plain JS defining `assert(input, output, prompt)`, built-ins only. Validated on the server: the criterion id must exist, code containing `require`/`import`/`process.` is rejected, and the code must compile and define `assert`.
- **model_2 generate (prompts)**: 2 variants per LLM criterion, judge instructions that say what PASS and FAIL mean.
- **model_3 evaluate**: one call per grader prompt per batch of 12 pairs, up to 4 calls in parallel. Returns `{pairId, verdict: PASS|FAIL, reason}`; a missing verdict or a failed call is recorded as a failure with an `error:` detail.
- `model_2` is one configuration (one system prompt style) with two prompts; `model_3` has a separate system prompt.
- Inputs and outputs are cut to 1,500 characters (3,000 for grading).
- CLI: `claude -p --output-format json --tools "" --json-schema <schema> --system-prompt <…>`, prompt on stdin, cwd = OS temp dir, `CLAUDECODE` removed, default model unless `CLAUDE_MODEL` is set, 240 s timeout. Reads `structured_output` and falls back to parsing JSON from `result`.

## Execution of code assertions
- `node:vm` with an empty-prototype context and a 500 ms timeout for each compile and each call. An exception or timeout counts as a failure, with the error message kept. `vm` is not a security boundary, so the UI shows all generated code.

## Stack, layout, styling
- Node 20, zero dependencies; `node:http` server; vanilla ES-module frontend, no build step; `node:test` for tests.
- Persistence: one JSON file (`data/state.json`), one project; Reset and Import start a new one.
- Layout: a seven-step tab bar (Data & prompt → Grade outputs → Criteria → Assertions → Grade & align → Select & report → Run & refine), with a check mark on each step that has been done. Cards on a light grey background, system font, a blue accent, green/red for pass/good and fail/bad.
- Criteria editor: name field, description textarea, a Code/LLM toggle, and keep/remove controls.
- Candidates are shown as syntax-highlighted code (a small regex highlighter) or prompt text, with a pass-rate bar and one dot per pair (hover for detail).
- Metrics are shown as horizontal bars with percentages, not as raw numbers.
- Loading: a header spinner with a message naming the model step; model buttons are disabled while it runs. There is no streaming. Errors appear in a red banner.
- Bundled sample data: 16 product-description outputs with deliberate flaws (invented features, emojis, too long, JSON instead of prose, keyword dump, missing call to action).

## Not implemented / limits
- Grades are binary only. There is no per-criterion grading.
- No editing of generated assertions by hand (the design has no human step on them).
- Model jobs are synchronous HTTP requests; there is no background job queue and no cancel.

## Did the design remind me of a published system?
Yes. The structure is almost certainly **EvalGen** from Shankar et al., "Who Validates the Validators?
Aligning LLM-Assisted Evaluation of LLM Outputs with Human Preferences" (UIST 2024), built into ChainForge.
The identifiers (criteria suggested by an LLM from the prompt and grades, code vs. LLM-grader candidates per
criterion, grading sampled outputs, selectivity, alignment, a false failure rate threshold, a report with
confusion matrices, "criteria drift" leading to refined criteria) match my memory of that paper.

Choices that came from that knowledge rather than from the design:
- Splitting each criterion into a **code** or **LLM** implementation, and generating **multiple candidates per criterion**.
- **Coverage / false failure rate** definitions and **alignment as their harmonic mean**.
- Selecting, per criterion, the **best-aligned candidate under the FFR threshold**.
- Treating an output as failing if **any** selected assertion fails it, for the set-level metrics.
- Binary good/bad (thumbs up/down) grading with an optional note.
- Weighting the "probability bad" estimate (output_confidences) by alignment, and sampling outputs from both ends of that estimate. EvalGen samples outputs by a confidence score; my exact formula and the alternating rule are my own.
- The framing of process 10 as revising criteria after seeing results ("criteria drift").
- The domain reading as a whole (an "LLM pipeline" whose outputs are evaluated). The identifiers alone suggest it, but my reading was certainly shaped by knowing the paper.
I did not look up the paper or ChainForge code. Layout, styling, prompts, sample data, and the stack are my own.
