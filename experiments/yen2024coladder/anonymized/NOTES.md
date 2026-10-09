# NOTES — decisions the design did not determine

The design gives nine processes as bare expressions. It has no goal, description, process names or
descriptions, representation descriptions, references or images. Everything below was my choice.

## Interpretation and domain
- **Domain:** step-based **data analysis**. r4 (artifact formal) is Python using pandas and matplotlib. I picked
  this because r4 is executed into a *collection of visuals* (P8 → r11*). Charts from analysis code fit that best.
- **r1** = natural-language task. A **dataset** choice sits next to it, because the code needs data to run.
  There are two bundled synthetic CSVs (`sales.csv`, `weather.csv`, generated with a fixed seed) and a CSV upload.
  The dataset schema and first rows go into r3 and into the modify prompt.
- **r2** (instruction graph) = a DAG of steps `{id, text, origin, status, codeRanges}` with dependency edges
  ("uses the result of"). Origin is user / model / hand-written code. Status is synced / pending (edited since
  the last code update) / code-edited.
- **r3** = a deterministic numbered prompt: steps in topological order with their dependencies, plus the dataset schema.
- **r5*** = `{nodeId|null, description, startLine, endLine}` segments. `nodeId: null` means the code does
  something no step mentions. **compose** attaches line ranges to steps and inserts null segments as new
  "added by model" steps, wired between their neighbouring steps in code order.
- **r6** = one review note (≤3 sentences) about the biggest ambiguity or assumption, telling the user which step
  to rewrite. The user then edits the steps (human modify) and presses "Update code from steps".
- **r7*** = 3–5 suggested next steps. Clicking one adds it after the selected step (or at the end) and
  **automatically** runs model modify, so select → modify is one gesture.
- **r8** = text the user highlights inside the selected step's text box. If nothing is highlighted, the whole step text is used.
- **r9*** = `{startLine, endLine, explanation}`. **r10** = those lines highlighted in the code view (up to 4
  colours) plus a match bar whose chips scroll to the lines.
- **P6 tool_1 modify** = a deterministic LCS line diff between old and new code. Step line ranges are remapped.
  Steps whose lines were deleted or changed are marked "code edited". Added blocks inside a step's range extend
  that step. Added blocks elsewhere become new "Hand-written code: …" steps.
- **P7 loop**: I read the step that returns to (r2_5 + r4_4) as the repeatable edit-steps → update-code cycle.
  It is the same "Update code from steps" button and can run any number of times. Every round is kept in History.
- **P9**: r12* = change records (step added/removed/reworded, link added/removed, code line added/removed)
  between a baseline snapshot and the current state. The baseline defaults to the first snapshot (r2_1 + r4_1)
  and can be any snapshot. r13 = the Compare tab: summary pills, a step list with diff colours, and a unified
  code diff. I showed the graph diff as a list rather than a second node-link view.
- **model modify** is one operation shared by P3, P4 and P7. The design uses the same unsuffixed `model` there,
  so it has one prompt. That prompt also receives the texts of deleted steps, so their code can be removed.

## Triggers (the design has no descriptions)
- P1 runs on "Generate code". **P2 runs automatically after P1, and P3 automatically after P2**, because both
  continue from the earlier outputs with no human step in between.
- P2 can also be rerun with "Link code to steps". After any model modify, line links are cleared because they
  would be wrong. They come back when the user relinks. This is a reuse of P2 on later versions, which the design
  only shows starting from r2_1 + r4_1.
- P4, P5, P6, P8 and P9 run on button press or tab open. Running code (P8) is allowed on any code version, not only r4_4.
- History also has a "restore" action that makes an earlier snapshot current. The design does not have this step.
  It is a convenience, recorded as a new snapshot.

## Model prompts
They are in `server/ops.js`, one system prompt per operation. Each prompt uses only the preceding state:
steps (with ids, order and dependencies) and code (line-numbered for decompose and match).
Shared code rules: pandas, numpy and matplotlib only; `pd.read_csv(DATA_PATH)`; one titled figure per chart;
no `plt.show()`; print labelled results; a comment per step. Outputs use `--json-schema` structured output and
are validated: line ranges are bounds-checked, unknown node ids become null, suggestions are de-duplicated and
capped at 5, and code fences are stripped.

## Provider
`callModel()` in `server/llm.js` spawns `claude -p --output-format json --tools "" --system-prompt … --json-schema …`.
It deletes CLAUDECODE from the environment, uses cwd = the OS temp dir, and sends the prompt on stdin. It reads
`structured_output`, or falls back to parsing JSON from `result`. The model is the CLI default, overridable with `MODEL_NAME`.

## Generative output handling (~)
A global busy pill with a spinner shows a label for each step, and action buttons are disabled while it runs.
Errors appear as a toast. Regeneration is available through "Review again" and "Suggest again". Code is not
reviewed before it is committed, because the design has no human step there. Instead, every version is
snapshotted and can be compared or restored.

## Stack, layout, styling
- Node 20 + Express 4 backend, stateless. Plain ES-module frontend with no build step. highlight.js
  (`@highlightjs/cdn-assets`) for Python highlighting. A hand-written SVG layered DAG layout (foreignObject nodes).
- State is persisted in `localStorage`. Figures are dropped from storage if the quota is exceeded.
- Three columns: **Task + Steps graph + step editor** | **Code** (view/edit, match bar, Run) | tabs
  **Assistant** (review, suggestions) / **Output** (figure gallery + stdout/traceback) / **Compare** / **Prompt** (r3) / **History**.
- Visual encoding: user steps have a solid blue border, model-added steps a dashed purple border, steps from
  hand-written code a dashed teal border. An orange left bar means changed and code not yet updated; an amber bar
  means code edited by hand. Line-range badges are on the nodes, and the selected step's lines are tinted in the code view.
- Execution: a `python3 -I` subprocess with matplotlib Agg. All open figures are collected as PNGs. There is a
  60 s timeout and no sandbox (local use only).
- Tests: `node:test` on the deterministic tools (translate, compose, diff, sync, extract, highlight mapping).
  The end-to-end flow (all 9 processes) was checked manually through the API and with a headless Playwright run.
  Those test scripts are not part of the repo.

## Did the design remind me of a published system?
Yes. The combination of a user-decomposed step graph, code generated from it, code linked back to steps,
model-added steps the user did not write, suggested next steps, and analysis code that produces charts reminded me of:
- **Kazemitabaar et al., "Improving Steering and Verification in AI-Assisted Data Analysis with Interactive Task
  Decomposition" (UIST 2024)**, with its *Stepwise* and *Phasewise* systems, where editable steps or phases drive
  code for data analysis.
- **CoLadder (Yen et al., 2023)**, a hierarchical tree of prompts for programming.
- **WaitGPT (Xie et al., 2024)**, which turns LLM-generated analysis code into an inspectable node diagram of data operations.

Choices that came from that background knowledge rather than from the design:
- picking **data analysis with pandas and matplotlib** as the domain, and bundling tabular datasets;
- treating r2 as a sequence or DAG of **analysis steps** whose code segments are shown next to them, and marking
  steps the model "assumed" (model-origin steps) differently from user steps;
- making the P3 note about **assumptions and ambiguities** in the steps (the "verification" idea), and making P4
  suggestions "next analysis steps";
- the idea of keeping steps and code synchronised in both directions.

The specific UI (three columns, SVG DAG, colour scheme, match bar, Compare tab), the data formats, the prompts,
and the deterministic sync and diff algorithms are my own, not taken from any of those papers.
I did not look any of these systems up during this run.
