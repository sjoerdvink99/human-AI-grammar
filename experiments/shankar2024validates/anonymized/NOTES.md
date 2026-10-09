# NOTES — decisions the design did not determine

The design gives only structure: ten expressions with opaque identifiers (r1…r24). It has no
goal, no descriptions (system, processes, or representations), no references, and no images.
So nearly everything except the step graph is a decision I made. They are listed below.

## Meaning of the representations (inferred)

| id | design type | my reading |
|---|---|---|
| r1 | instruction language | the prompt whose outputs are being evaluated |
| r2 | artifact record* | LLM outputs `{id, input, output}` |
| r3 | evaluation record* | human grades `{outputId, grade: good\|bad, note}` |
| r4 | instruction record* | evaluation criteria `{name, description, implementation: code\|llm}`; r4_1 = model suggestions, r4_2 = human-edited, r4_3 = revised after results |
| r5 | artifact record | output picked for grading |
| r6 / r9 | instruction record* | criteria split by implementation type (code vs. LLM judge) |
| r7 | artifact formal* | candidate JavaScript assertion functions |
| r8 | evaluation tabular | candidate × output pass/fail from executing r7 |
| r10 | instruction language* | candidate LLM-judge prompts |
| r11 | evaluation tabular | candidate × output pass/fail from the judge model |
| r12 | evaluation record* | per-output join of the human grade with every candidate's verdict |
| r13 / r14 / r15 | evaluation numeric | per-candidate coverage, false-failure rate, alignment |
| r16 | artifact record | ungraded output the candidates disagree on most |
| r17 | instruction numeric | maximum acceptable false-failure rate |
| r18 | artifact record* | the selected evaluator per criterion |
| r19 | evaluation record | report card for the selected set |
| r20 | evaluation tabular* | per-criterion confusion tables |
| r21 | evaluation visual | bar chart of coverage / false-failure rate |
| r22 | instruction categorical | run scope: all / failing / passing rows |
| r23 | evaluation tabular | selected set executed on all outputs |
| r24 | artifact tabular | composed results table (CSV-downloadable) |

## Process-level interpretations

- **P1:** the generated criteria (r4_1) are held as suggestions and are not used until the human adds them and presses Save. This is the human review before commit that `~` followed by a human step calls for.
- **P2 loop:** `tool_1 select` gives the first ungraded output in dataset order, with a Skip button. Grading triggers the next selection.
- **P4/P5 `tool_2 select`:** filters criteria by their `implementation` field. The human sets that field in the editor, and the model suggests it in P1.
- **P5 `model_3 evaluate`:** one model call per judge prompt per batch of 15 outputs. Each call returns a verdict per output, and a missing verdict is shown as an error (grey).
- **P6:**
  - `tool_1 evaluate` is recomputed whenever grades or results change, as a derived view on the server.
  - The human-evaluate step (r12 → r12_2) is a new grade on r16. It goes into the same grade store as r3, so P2 and P6 share grades.
  - The loop back to r12_1 is the automatic recomputation.
- **Metrics:** only graded outputs count.
  - Coverage = the share of bad-graded outputs that a candidate fails.
  - False-failure rate (FFR) = the share of good-graded outputs that it fails.
  - Alignment = the harmonic mean of coverage and (1 − FFR).
  - For the set (r19), an output fails if any selected evaluator fails it.
- **P7:**
  - Selection picks, for each criterion, the candidate with the best alignment among those with FFR ≤ threshold. Ties go to the higher coverage.
  - A criterion with no candidate under the threshold is listed as unmet.
  - Selection is re-run only when the user presses the button (the human-specify trigger). A "grades changed" badge warns when it is out of date.
  - Stale candidates are excluded. A candidate is stale when its criterion's description or type was edited after it was generated.
- **P8:** runs automatically whenever a selection exists. `tool_3 translate` produces a server-side SVG.
- **P9:**
  - r22 is a filter on the composed table. The design only said "categorical", so this is my choice.
  - **Deviation:** `tool_3 execute` re-runs code assertions in the sandbox, and it reuses judge verdicts already computed for the same (candidate, output) pair. A judge verdict that is missing is requested from model_3 through the same `runJudge` function. The design lists this step as a tool, but executing a judge prompt needs a model.
- **P10:** the same criteria editor appears beside the results. Saving creates version r4_3, and every earlier version is kept with a "Revert to this" button. Candidates of deleted criteria are dropped. Candidates of edited criteria are marked stale.
- **Process start:** the data comes from pasted or uploaded JSON or CSV, or from a bundled sample (customer-support email summaries with deliberately flawed outputs). Loading new data resets the session.

## Stack, data formats, libraries

- Node 20 with Express 4 (the only runtime dependency). The frontend is a single vanilla JS file with no build step. Tests use `node:test`.
- Persistence is one JSON file, `data/session.json`. There is one session and no accounts.
- Assertions are JavaScript `function assertion(input, output) → boolean`.
  - They run in `node:vm` with a 200 ms timeout.
  - A denylist blocks `require`, `import`, `process`, `globalThis`, `Function`, `constructor` and `eval`.
  - This is not a security boundary.
- Model calls:
  - **Mechanism:** `claude -p --output-format json --model … --tools "" --system-prompt … --json-schema …`. The prompt goes on stdin, cwd is `/tmp`, and `CLAUDECODE` is removed from the environment.
  - **Parsing:** the code reads `structured_output` and falls back to parsing JSON from `result`.
  - **Limits:** at most 4 calls run at once, and each times out after 240 s.
  - **Models:** model_1 = sonnet (criteria), model_2 = sonnet (assertions and judge prompts), model_3 = haiku (judge, the cheaper model since it runs most often).
  - **Swapping provider:** everything goes through `callModel` in `server/llm.js`.
- Validation of generated output:
  - Criteria with no name are dropped, and the implementation type is coerced to code or llm.
  - Assertion code must compile and define `assertion`, otherwise it is dropped.
  - Empty judge prompts are dropped.
  - Every output id must get a judge verdict.
- `MOCK_MODEL=1` gives deterministic fake model output for tests and offline demos.

## Model prompts (summarised; full text in `server/prompts.js`)

- **model_1 generateCriteria:**
  - Input: the prompt plus up to 25 outputs, with human grades and notes inline as XML-ish tags.
  - Asks for 3–6 pass/fail criteria with a name, a description and an implementation type. "code" is meant for things a deterministic check can verify reliably.
- **model_2 generateAssertions:** per criterion, with 8 example outputs. Asks for 2–3 different JS implementations that vary in strictness or approach, with no imports or async.
- **model_2 generateJudgePrompts:** per criterion, with 8 example outputs. Asks for 2–3 judge instructions that vary in strictness or emphasis.
- **model_3 judgeOutputs:** a strict-evaluator system prompt. It applies one instruction to each output independently and returns `{outputId, pass, reason}`.

## Layout and interaction

- There are five tabs that follow the workflow: 1 Data & grading · 2 Criteria · 3 Implementations · 4 Report · 5 Run & revise. A sticky header shows a status summary.
- **Tab 1 (grading):** a grading card with 👍/👎, an optional note, and Skip. The full output list next to it also has inline grade buttons.
- **Tab 2 (criteria):** model suggestions on the left with Add / Dismiss / Add all. The editable criteria list is on the right, with a code / LLM-judge dropdown, unsaved-changes state and version history.
- **Tab 3 (candidates):**
  - Each criterion is a card listing its candidates. Each candidate shows its code or prompt, coverage / FFR / alignment bars, and a strip of per-output verdict squares. The outline of each square shows the human grade, and its tooltip shows the reason.
  - A sticky side card shows the most informative output to grade next.
- **Tab 4 (report):**
  - A threshold slider (step 0.05, default 0.25).
  - The report card numbers and the SVG chart.
  - A per-criterion confusion table (caught / missed / false fail / correct pass).
  - The selected evaluators, downloadable as JSON.
- **Tab 5 (run & revise):** a segmented control for the scope, a results table with pass/fail colouring, CSV download, and the criteria editor for revision.
- Long model operations show a spinner and disable their button. Errors appear in a toast. Partial failures (one criterion failing) are reported without discarding the rest.
- Dismissing a suggestion without saving afterwards is local only: the suggestion reappears after a reload.

## Verification done

- `npm test`: 6 unit tests plus one end-to-end HTTP walk through all 10 processes with the mock model. All pass.
- One run against the real Claude CLI on the sample data took the full path through all 10 processes: data, grades, criteria generation, code candidates, judge candidates and judging, selection and report, run and CSV, revision. It gave sensible criteria and assertions. The selected set had coverage 0.83 and FFR 0 on 10 graded outputs.
- A headless-DOM (jsdom) smoke test rendered all five tabs without errors. It also exercised grading and adding and saving a criterion.
- Not tested: a real browser.

## Did the design remind me of a published system?

Yes. The structure matches **EvalGen**, from Shankar et al., "Who Validates the Validators? Aligning LLM-Assisted Evaluation of LLM Outputs with Human Preferences" (UIST 2024), which was built into ChainForge. The signs: a prompt plus outputs plus grades leading to model-suggested criteria, separate code-assertion and LLM-judge branches with multiple candidates each, a step that compares candidates against human grades, a numeric threshold choosing one implementation per criterion, a report card, and revising criteria after seeing the results ("criteria drift"). I did not look it up. The following choices came from my memory of that paper rather than from the design:

- **Reading of the identifiers:** reading r1–r4 as prompt, outputs, thumbs-up/down grades and criteria. Reading r7/r10 as code assertions vs. LLM-judge prompts. Splitting criteria by implementation type ("code" vs. "llm").
- **Metrics:** the names coverage, false-failure rate and alignment, and defining alignment as the harmonic mean of coverage and (1 − FFR).
- **Threshold and selection:** making r17 a false-failure-rate threshold, and picking the best-aligned candidate per criterion under it.
- **Grading:** binary good/bad grades with an optional note, and having the system choose which output the user grades next. EvalGen samples outputs for grading; my "most disagreement" heuristic is my own.
- **Report:** calling r19 a "report card", and showing per-criterion confusion counts.
- **P10 revision:** framing P10 as criteria revision after seeing the graded results (criteria drift).

These choices are my own and not from the paper: the JavaScript (not Python) assertions, the r22 scope filter, the CSV composition in P9, the tabbed layout, the sample dataset, the model assignments and all prompt wording.
