# NOTES — decisions the design did not determine

`design.json` gives only the expressions. The goal, description, process descriptions,
representation descriptions, references, and images are all empty, and identifiers are opaque
(`r1`–`r18`). So everything below the level of "role + medium + actor + operation" was my own decision.

## Meaning of the representations (inferred)
The application domain is the biggest choice. Tabular artifacts plus formal code that a tool evaluates and executes,
followed by intermediate tables and a graph over them, made me read it as **an AI assistant for data
transformation and analysis with pandas**.

| id | design type | what I chose it to be |
| --- | --- | --- |
| r1 | artifact tabular* | user-loaded CSV source tables (plus bundled sample `orders`/`customers`) |
| r2 | artifact tabular* | **target-table sketches**: the user types the output column names and a few example values. The design gives no hint, and r1 stays unchanged after `[human modify]`, so I read r2 as a new table the human makes next to r1 |
| r3 | instruction record* | output spec per sketch, `{name, columns:[{name, type, examples}]}`, with types inferred by regex (number/date/boolean/text/unknown) |
| r4 | instruction language | the task, in a free-text box |
| r5 | artifact language | "context notes", a free-text box. Clarification answers are appended under a `Clarifications:` heading. The grammar keeps r5 at version 1 after `tool_1 compose`, and I took that as "the same notes, accumulated" |
| r6 | instruction record* | clarifying questions `{id, question, options[]}` (1–4 of them, 2–4 options each) |
| r7 | instruction record* | `{id, question, answer}`; the user picks an option chip or types an answer |
| r8 | instruction language | a self-contained refined specification |
| r9 | artifact record | plan `{steps:[{id, title, description, inputs[], output}]}`, 2–8 steps |
| r10 | artifact formal | Python/pandas `def transform(tables) -> DataFrame` with one `# Step N: …` comment per step |
| r11 | evaluation record | `{ok, errors:[{kind: syntax/runtime/type, message, line}], warnings[], outputPreview}` |
| r12 | artifact language | numbered step list taken **deterministically** from the `# Step N:` comments, because the design makes this a tool step |
| r13 | instruction language | a one-line change request |
| r14 | artifact formal | `def transform_traced(tables, trace)`, the same logic written by the model with `trace(name, df, inputs, step, description)` calls |
| r15 | artifact tabular* | source tables plus every traced DataFrame (the first 200 rows of each, with the full row count) |
| r16 | artifact graph | lineage DAG: nodes are tables, edges are "derived from" (taken from the `inputs` passed to `trace`) |
| r17 | selection categorical | id of the clicked node |
| r18 | artifact tabular | the table for that node, shown full-width beside the graph |

## Triggers and flow (no process descriptions)
- P1: the user presses "Extract spec". Sketches are optional, and P2/P3 work with an empty r3.
- P2: started by "Ask clarifying questions". Pressing "Add N answers to context" runs compose and closes the questions, so the loop returns to the starting state. The user can ask again, and that call sees the updated notes, so questions already answered aren't asked again.
- P3: "Generate code" runs refine → plan → code → check in sequence, with a progress label for each stage. The refined task (r8) and the plan (r9) appear as folded sections.
- P4: runs **automatically** when P3's check fails, looping in server code up to 3 repair rounds. There is also a manual "Repair" button whenever the latest check shows errors, and the number of auto-repair rounds is shown.
- P5/P6 contain no evaluation step, so after an edit the check is marked "code changed since last check" and the user presses "Check again". I did **not** auto-evaluate or auto-repair after P5/P6, to stay faithful to the expressions. As a result, a P5/P6 edit only gets checked once the user asks for it.
- P7: started by "Run with intermediate tables". After the run the `result` node is pre-selected. If the code changes, the run is flagged as stale.
- Code versions (r10_1, r10_2, …) are kept in a dropdown with "Revert". The design doesn't require this, but the version changes and loops made it cheap and useful. A revert adds a new version instead of deleting the later ones.

## Model prompts
- There is one system prompt and one user prompt per operation, in `server/models.js`. Each prompt is built only from the representations in the state just before that step. Tables are always included as name, columns, row count, and the first 5 rows.
- Shared code rules: pandas/numpy only, `def transform(tables)`, return one DataFrame, `# Step N:` comments.
- Validation: the model must return JSON in a given shape. Code must define `transform(tables)` and contain a `# Step 1:` comment; instrumented code must define `transform_traced` and call `trace(`. On a validation failure the call is retried once, with the error added to the prompt.
- `model_1`, `model_2`, and `model_3` are the same CLI model with different system prompts. The model can be set with `SYSTEMX_MODEL`.
- The model provider is `claude -p --output-format json --system-prompt … --tools "" --no-session-persistence`, run in the OS temp directory with `CLAUDECODE` unset. Everything goes through `callModel()` in `server/llm.js`.

## Execution
- Code runs in a `python3` subprocess (`server/runner.py`) with a 30-second timeout. Tables are sent as CSV and parsed with `pd.read_csv`, so pandas infers the dtypes. **This is not a security sandbox**: it runs model-written code locally and is meant for a single local user.
- The check (tool_2) catches syntax errors, runtime errors (with the line number in the code), and a non-DataFrame return value. It also warns about an empty result, columns that are all missing, and duplicate column names. It does **not** compare the result against r3, because r3 isn't in tool_2's input state.
- If the instrumented code doesn't trace `result`, the runner adds it. If execution fails partway, the tables traced so far are still shown along with the error.

## Stack, layout, and styling
- Node 20 + Express 4 backend (`server/`), React 18 + TypeScript + Vite 5 frontend (`web/`). No database: all state lives in the browser's React state and the server is stateless.
- Deterministic tools that don't need Python (tool_1, tool_3, tool_5, CSV parsing) run in the browser.
- Layout: three columns (data and sketches | task and clarification | code workspace), with a full-width "Run & inspect" panel underneath. It collapses to one column below 1100px.
- Light neutral theme with one blue accent. Every panel and field carries a small monospace tag with its design identifier (`r10`, `P5 · r12`, …) so it can be traced back to the design.
- I wrote my own small Python syntax highlighter (no library). `# Step` comments are shown in bold blue, and error lines are highlighted red.
- Lineage graph: hand-written SVG with a layered layout (column = longest path from a source), source tables in green, intermediates in white, the result in blue, and the selected node outlined in orange.
- Tests: `node --test` covers the Python runner (evaluate OK, runtime error with line number, syntax error, traced execution) and the JSON parsing. The model steps were checked manually through the API (see the verification section below).

## Verification
- `npm run build`, `npm run typecheck`, and `npm test` (5/5) pass.
- I walked through every server endpoint with real CLI model calls on the sample data: P2 questions, P3 refine/plan/code/check, P6 edit, P7 instrument+execute (11 intermediate tables with correct lineage), and P4 repair of a broken program (fixed in 1 round). P5 uses the same code path as P6 with a different prompt and was not called separately.
- I did not drive the UI in a browser. The frontend compiles and is served, but the click-through was not exercised in a real browser.

## Did the design remind me of a published system?
Yes. The structure — clarifying questions, a refined task, step decomposition, code, an editable step-wise
explanation that regenerates code, and execution with an inspectable graph of intermediate tables — reminded me of:

- **Kazemitabaar et al., "Improving Steering and Verification in AI-Assisted Data Analysis with Interactive Task Decomposition" (UIST 2024)**, with its Stepwise/Phasewise conditions. From this I took the idea of a step-wise natural-language explanation that the user edits to steer the code (P5), and making the code and the explanation correspond step by step (the `# Step N:` comment convention).
- **WaitGPT (Xie et al., 2024)**, which shows LLM-generated data-analysis code as a node-link diagram of table operations with inspectable intermediate tables. From this I took reading P7 as table lineage, with nodes = tables and clicking a node to see its contents (r16–r18).
- The "target-table sketch" reading of r2/r3 came from general familiarity with programming-by-example data wrangling (e.g., example-driven tools such as Data Formulator / FlashFill-style systems), not from the design.
- Pandas as the code language, the auto-repair loop based on running the code on the real data, and the clarifying-question format are general LLM-for-data-analysis conventions I know, not something the design specifies.

I did not look up any of these systems during the build. Everything above comes from memory.
