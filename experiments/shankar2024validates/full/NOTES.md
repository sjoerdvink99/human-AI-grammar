# NOTES — decisions the design did not determine

The design has 10 processes, a goal, and a description. It has **no representation descriptions, no references, and no images**, so every field and format below was inferred.

## Stack and libraries
- Node 20 with the built-in `http` module. There are **no npm dependencies**, no framework, and no build step.
- The frontend is vanilla ES modules with string templates and one CSS file. There is no UI framework or chart library: bars and confusion matrices are HTML/CSS.
- Python 3 (`python3 -I`) executes generated code assertions (`server/pyrunner.py`).
- Tests use `node --test`. A `MOCK_MODEL=1` switch gives deterministic model replies for tests and demos.
- Persistence is one JSON file per session in `data/sessions/`. Background jobs are in-process; a job running when the server restarts is marked failed.

## Model provider and prompts
- All model calls go through `callModel()` in `server/llm.js`. It runs `claude -p --output-format json --tools "" --no-session-persistence --model <m> --system-prompt <s>` with `CLAUDECODE` removed and the prompt on stdin. Up to 4 calls run at once.
- model_1 (criteria inference) and model_2 (assertion synthesis) default to `sonnet`; model_3 (the evaluator LLM) defaults to `haiku` for speed. Each is configurable by env var.
- The design's descriptions for processes 4 and 5 say "model_1 generates candidate…", but the expressions say `[model_2 generate]`. I followed the expressions: synthesis has its own role (`model_2`) with separate prompts and configuration.
- Prompts (in `server/models.js`):
  - **inferCriteria**: the prompt template, 6 evenly spaced example pairs, and any preliminary grades with explanations. It asks for 3–7 binary criteria as JSON `{name, description, evaluator: code|llm}` and recommends code for format/length/string checks and an LLM for judgement.
  - **generateCodeAssertions**: 3 candidate Python functions per criterion, with signature `def assertion(output: str, inputs: dict) -> bool` (True = pass), standard library only, "genuinely different strategies or strictness levels".
  - **generateGraderPrompts**: 2 candidate yes/no grader prompts per criterion, varied in wording and strictness.
  - **gradeWithPrompt**: one grader prompt plus a batch of up to 8 items (`id, inputs, output`) per call. It returns JSON verdicts; a missing verdict becomes `null`.
- Validation: JSON is extracted from replies (code fences and prose are tolerated). Evaluator values are coerced to `code|llm`, and code candidates must contain `def assertion(`. The runner checks with `ast` that a top-level `assertion` exists, and a compile error marks the candidate as errored. Each item gets its own exception handling, so a raising assertion gives `pass: null` (no verdict) rather than a fail.

## Data formats
- `pipeline_pairs`: `{id: "p1", vars: {...}, output}` objects, loaded from JSON or CSV. All non-output fields become template variables. A session holds 2–500 pairs.
- `criteria`: `{id, name, description, evaluator, selected}`. criteria_1 (the model suggestions) is stored separately from criteria_2 (the edited version).
- Grades: `{pair_id, grade: good|bad, explanation}`. Explanations are collected only for bad grades, as the design says. Re-grading a pair replaces its grade.
- Results tables: `{assertion_id, pair_id, pass, error?}`. Evaluation results: `{pair_id, criterion_id, pass, error}`.
- `human_grades_1` is initialized from `preliminary_grades_1` when implementation starts, because process 6 takes preliminary grades as input.

## Algorithms (tool_1)
- **Alignment** = harmonic mean of coverage (share of bad-graded outputs the assertion fails) and 1 − false failure rate (share of good-graded outputs it fails). It is undefined until at least one good and one bad grade exist.
- **Output confidence** (estimated P(bad)) = the share of candidate assertions that fail the output. Each assertion is weighted by its alignment (0.5 while unknown) and down-weighted when its pass rate is close to 0 or 1.
- **Adaptive sampling** alternates between the ungraded output with the highest estimated P(bad) and the one with the lowest; ties are broken randomly. Grade First samples uniformly at random.
- **Selection**: for each criterion, keep the candidate with the highest alignment, then the highest coverage, then the lowest FFR, among those with FFR ≤ threshold. If none meets the threshold, the lowest-ranked fallback is still shown, flagged "threshold not met". The threshold is optional: a checkbox plus a slider from 0–100% in 5% steps, default 20%.
- **Aggregate report**: an output fails the evaluator set if any selected assertion fails it. The confusion matrix for each criterion is graded bad/good × assertion fails/passes.

## Interaction and layout
- Left step rail: Pipeline data → Grade first → Criteria → Grade outputs → Report card → Table View → Refine. The top bar has a session picker and a New session button. Deep links use the form `#<session>/<step>`.
- Criteria screen: three mode cards (Infer / Grade First / Manual). The editor rows have an include checkbox, name, description, a Code|LLM segmented toggle, and delete, plus "+ Add criterion" and "↻ Suggest again". Grade First's "Continue" triggers inference straight away.
- Grade screen: a progress bar for the background implementation job, and a grading card showing the variables, the output, an expandable filled prompt, the estimated good/bad, and every candidate's verdict on this output. Good/Bad buttons have keyboard shortcuts G/B, with an optional explanation box. A side panel lists candidates with pass rate, coverage, FFR, and an alignment bar; each expands to show its code or prompt. Grading is available while candidates are still being generated, and the UI polls every 1.5 s.
- "Stop grading & select assertions" ends the process 6 loop and runs process 7.
- The report card has three headline tiles (alignment, coverage, FFR), then one card per criterion with bars, a shaded 2×2 confusion matrix, and the selected function or prompt.
- Table View has one row per pair: the variables, the output, the developer's grade, and a pass/fail chip per criterion, with each column's pass rate in its header. Multi-Eval re-executes the selected evaluators rather than reusing cached results.
- Refine opens a new session that keeps the same prompt and pairs but starts with no grades, a link back to its parent, and the revised criteria (criteria_3). The criteria screen opens so the developer can implement them.
- Re-implementing in the same session replaces earlier candidates and results but keeps grades.
- Visual style: neutral light theme, indigo accent, green/red for pass/fail.

## Sample content
- `data/sample.json` is an invented product-description pipeline with 18 outputs. It deliberately includes problems: emojis, too long, missing or wrong price, an "As an AI" disclaimer, a terse and robotic output, and a missing friendly tone.

## Verification
- `npm run check` and `npm test` (5 tests, including a mocked full flow) pass.
- A live run with the real CLI covered: create session → Grade First ×5 → Infer (7 criteria, about 6 s) → Implement 4 criteria (9 code candidates, 4 grader prompts, about 16 s) → adaptive grading ×8 → select with FFR ≤ 20% → report card → Multi-Eval (72 verdicts) → Refine into a new session. Screenshots of the grade, report, and table views were checked. Every transformation in the design is reachable from the UI.

## Did the design remind me of a published system?
Yes. It closely matches **EvalGen**, from Shankar et al., "Who Validates the Validators? Aligning LLM-Assisted Evaluation of LLM Outputs with Human Preferences" (UIST 2024). EvalGen is built into **ChainForge** (Arawjo et al.), which is clearly "tool_3 = visual prompt engineering and evaluation toolkit" with its Multi-Eval node and Table View. I did not consult the paper or any code; the following choices came from my memory of it rather than from the design:
- Defining **alignment as the harmonic mean of coverage and (1 − false failure rate)**. The design only says "alignment", "coverage of bad responses" and "false failure rates".
- The **"Grade First" minimum of 5** and the **Infer / Grade First / Manual** three-way entry point are named in the design. Presenting them as three side-by-side mode cards is loosely inspired by my recollection of EvalGen's UI.
- Treating a set of selected assertions as **failing an output when any assertion fails** in the aggregate report card.
- Using **thumbs up / thumbs down** grading with an optional explanation, and showing a confusion matrix per criterion.
- Assertion functions that take the output and return a bool, and grader prompts that are yes/no questions, as in ChainForge's evaluator nodes. My signature `assertion(output, inputs)` is my own simplification.
- Using the name "Multi-Eval" and "Table View" (both in the design), and the button "Return to toolkit". I did not recreate ChainForge's node-graph canvas: the "toolkit" here is the Table View step, not a visual flow editor.
- The alternating "likely bad / likely good" sampling is in the design. The specific confidence estimate (alignment-weighted failing share) is my own and is not taken from the paper.
