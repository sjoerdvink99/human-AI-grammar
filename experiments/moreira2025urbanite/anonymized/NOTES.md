# NOTES — decisions the design did not determine

The design gives only 12 grammar expressions. It has no name beyond "System X", and no goal, description, process
descriptions, representation descriptions, references or images. So **what the system is for** and **what each identifier
contains** are my own interpretation. Everything below is my choice, not something the design specified.

## 1. Overall interpretation
- **Domain:** I read the system as an LLM-assisted planner for analysing tabular data. Four things pointed me there:
  `tabular` datasets (r9, r22), `formal` code that a tool executes on them (r16, r11), a result rendered as a `visual` (r25),
  and an instruction → spec → graph-of-steps decomposition (P1).
- **What the identifiers mean:**
  - r1 = the user's request.
  - r2 = the expanded analysis goal.
  - r3 = a structured spec.
  - r4 = an automatic readiness verdict on r3.
  - r5/r8 = the workflow graph of analysis steps.
  - r6* = a natural-language instruction per step.
  - r15/r16 = the instruction and code of one selected step.
  - r21 = literal parameters of the code.
  - r28/r29 = the version history and the version tree of the workflow.
  - The full table is in `PLAN.md`.
- **Process 2** I read as a reverse mode, "Explain a pipeline". The user builds a SQL pipeline by hand, runs it, and the model
  describes each node (r13*) and infers the overall goal (r14). It is a separate tab and shares only the dataset with
  the planning flow. The design links it to no other process.
- **Process 12** (r8_2 → r28 → r29 → r8_3) I read as version history:
  - Every workflow graph embeds its version snapshots, so `extract` works from the graph alone.
  - `compose` builds a parent-linked tree of versions.
  - Selecting a version restores it as a *new* version, so nothing is lost.
- **tool_1 vs tool_2:** tool_2 = the SQL engine (sql.js / SQLite, run on the server). tool_1 = deterministic TypeScript
  utilities (spec check, graph compose/insert, parameter extract/apply, chart, version tree).

## 2. Triggers and flow (no process descriptions were given)
- **P1** runs as one automatic chain when the user clicks "Plan analysis": expand → translate → evaluate → decompose. It stops
  at the human selection step (checkboxes on the proposal; all steps checked by default). "Regenerate" re-runs decompose.
  - r4 does not block decomposition. The verdict and its reasons go into the decompose prompt, and the model is asked to add
    steps that resolve the problems.
  - r6* is kept in full after compose (the design carries r6_1 forward unchanged). Only the steps in r8 are shown.
- **P3** starts when the user clicks a step (a graph node or a list item). The step's r6 text becomes r15_1, and code is
  generated on request with "Generate code".
- **P4** is the "Add a step" panel: the model proposes 3 candidates, the user picks one, and it is inserted after the
  dependencies the model named (unknown ids are dropped).
- **P5** starts when the user saves an edited goal. It produces textual suggestions (r20*). The design has no step that turns
  them into graph changes, so I added a "use as new step" link that only prefills the P4 specification field. That is still the
  human `specify` step of P4, not a new transformation.
- **P6** starts with "Save steps & update goal" after the step texts are edited. It appends a new goal version. I allow it even
  when the goal has never been edited (r2_1 rather than r2_2).
- **P7 / P8** are the two sync buttons: "Update code from instruction ↓" and "Update instruction from code ↑".
- **P9:**
  - "Extract parameters" lists the literals used in comparisons, `IN` lists, `BETWEEN`, and `LIMIT`/`OFFSET`. It skips format
    strings and arithmetic constants.
  - The user edits the values, then "Apply parameters" substitutes them into the code and re-describes it with the same model
    prompt as P8.
- **P10:** "Run" executes the current step code on the loaded dataset. The user then picks table/bar/line/scatter, with x/y
  menus pre-filled using a heuristic. The chart is rendered as SVG.
- **P11:** a question box below the step. Answers stack newest first.
- **Versions:**
  - r2, r6, r15 and r16 are stored as arrays of versions.
  - Earlier versions are viewable in collapsible "N versions" lists.
  - Only the workflow graph (P12) has a restore action.

## 3. Data formats
- Datasets are CSV, parsed with papaparse. A column is numeric if every non-empty value parses as a number. The data is loaded
  into SQLite table `data`.
- The step code is **SQLite SQL**. It must be a single `SELECT` / `WITH … SELECT`, which is validated on the server. Earlier
  steps are recomputed with CTEs rather than materialised, so every step runs standalone.
- Pipeline nodes in P2 are SQL views named after the node. Edges are derived from name references in the SQL. The output is
  the last node in topological order.
- Results are capped at 2000 rows.
- The dataset schema reaches the model through **r1**: the request has a line listing the dataset's columns appended to it.
  The expand prompt carries a "Columns available:" line into r2, and r3.dataset_columns takes the columns from that line. This
  way the model prompts use only the preceding state, as the grammar requires. r8 then carries `columns` as graph metadata,
  and later code prompts use it.
- The spec check r4 has three values (`ready | incomplete | inconsistent`), each with reasons.
  - `inconsistent`: r3 references columns that are not in its own dataset column list.
  - `incomplete`: an empty objective, operations, output or column list, or any open question.

## 4. Model prompts
- They are all in `server/prompts.ts`, one per operation.
- Each asks for a JSON object, which is validated with zod. If validation fails, the error is sent back once for repair.
- Further constraints are enforced in code: step ids must be snake_case, and dependencies may point only to earlier steps. P2
  rejects output that leaves a node undescribed. Code must be a single SELECT.
- The system prompt is appended through `--append-system-prompt`. File, shell and web tools are disabled for the CLI call.
- Prompt wording, lengths ("3–8 steps", "3 candidates", "max ~150 words") and styles are my choices.

## 5. Libraries and stack
- Vite + React 19 + TypeScript.
- Express 5, run with `tsx`.
- `sql.js` (WASM SQLite, so no native build), `zod`, `papaparse`.
- vitest for tests.
- No UI kit, graph library or chart library: the node-link views, layered layout, SQL highlighter and charts are hand-written
  SVG/CSS.
- Persistence: plan state goes to `localStorage`. There is no database.
- The model provider is the local `claude` CLI behind `server/model.ts`. Swap it by changing only that file.

## 6. Layout and styling
- **Header:** the mode tabs ("Plan from a goal" / "Explain a pipeline") and the dataset chooser (the bundled
  `sample_sales.csv`, or a CSV upload).
- **Plan mode has three columns:**
  - left: request, goal, spec and verdict, suggestions;
  - centre: proposal review, or the workflow graph with step instructions, Add a step, and Versions;
  - right: the selected step's instruction ↔ code ↔ parameters → run/chart → ask.
- **Look:** neutral light theme with one blue accent and verdict colours (green / amber / red).
- **Identifier labels:** small grey tags (e.g. `r15 · v3`) show which design identifier each widget holds, so the UI can be
  traced back to the design.
- **Loading:** an inline spinner with a stage label; errors appear inline.

## 7. Verification
- `npm run typecheck`, `npm run build` and `npm test` pass (9 tests: tool functions, SQL execution, and render smoke tests of
  the proposal view and of the workflow + step-detail + versions view).
- `scripts/smoke.ts` ran every model and tool step of all 12 processes against the running server with the real Claude CLI,
  and all succeeded. Model calls took about 4–13 s each.
- **Not verified:** no browser was available, so I did not click through the UI interactively. The render tests confirm that
  the views render from populated state, and the API smoke test confirms that every transformation works.

## 8. Did the design remind me of a published system?
Yes, partly, though not of one specific system with confidence:
- The combination in P1, P3 and P7–P8 reminded me of research prototypes for LLM-assisted data analysis that decompose a goal
  into a step graph and keep each step's natural-language description and code in sync in both directions. Examples are
  Microsoft's work on "phasewise/stepwise" data-analysis assistants and Low-code LLM (Cai et al., 2023), where users edit an
  LLM-generated workflow graph.
- P2 (explain an existing pipeline) reminded me of code-to-explanation tools for data wrangling scripts.

Choices that came from that general knowledge rather than from the design:
- **The data-analysis domain itself.** The design never says "data analysis".
- **Code ↔ instruction sync buttons.** Treating P7 and P8 as "update the code from the description" and "update the
  description from the code".
- **Literal parameters.** Reading r21 as tunable literal parameters extracted from code.
- **P12 as version history.** Treating it as a branching version tree with restore.

I did not use any specific system's UI, names or prompts. SQL rather than Python, the layout, and all prompts are my own
choices.
