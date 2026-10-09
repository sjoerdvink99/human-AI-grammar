# NOTES: decisions the design did not determine

The design fixes the processes, the actors, and the representations. Everything below is something I chose.

## Stack and libraries
- **No npm dependencies.** The backend uses Node 20 `node:http`. The frontend is vanilla ES modules and CSS with no build step. Deterministic tools that both sides need (tool_1 extract/compose, tool_2, tool_3, tool_5) live in `public/shared/` and are imported by the browser and the server.
- **Python runtime uses only the standard library** (`runtime/wrangle.py`). It does not use pandas, so the app runs on any Python 3. Tables are passed as `{name, columns, rows}` JSON.
- **Model provider:** `callModel()` in `server/model.js` is the only provider function. It runs `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`, sends the prompt on stdin, and removes `CLAUDECODE` from the environment. It reads `structured_output`, falling back to JSON parsed out of `result`. The model is the CLI default unless `SYSTEMX_MODEL` is set.
- **Tests:** `node --test`. `SYSTEMX_FAKE_MODEL=1` swaps in a deterministic stub so the pipeline tests run offline. `npm run check` is the static check: `node --check` on every JS file, importing the shared and server modules, and `py_compile` on the runtime. There is no TypeScript, so there is no separate type checker.
- **Persistence:** none. State lives in browser memory, and reloading starts over.

## Layout and styling
- Two columns. The **left** column is the data workspace, with tabs *Tables* and *Results & provenance*. The **right** column holds the *Chat* panel on top and the *Script* panel below it, with tabs *Steps*, *DSL*, and *Intent & plan*, plus a green *Run script* button.
- The Tables tab has one tab per table, an *Original / Demonstrate* toggle, a yellow demonstration toolbar, the grid, and a live list of recorded diffs.
- Colours: neutral greys, blue accent, green for "ok" and final outputs, red for errors, yellow for edited cells and steps, light green for inserted rows and steps.

## Interaction details
- **Demonstration (P1).** Editing happens only in *Demonstrate* mode, on a copy (`demo_tables`). You can:
  - edit a cell by double-click, Enter, or just typing;
  - insert or delete rows and columns from the toolbar;
  - move a row or column by dragging its header;
  - rename a column by double-clicking its header;
  - sort by the selected column.

  I added sorting as a demonstrable action. The design lists "edits, moves, insertions, or deletions", and sorting is a kind of move. *Reset demonstration* discards the copy.
- **tool_1 extract** runs automatically after every edit, so the diff list stays current. There is no separate "record" button.
- **Chat composer** has two modes: *New request* (P2→P3) and *Correct script* (P6). The composer switches to *Correct script* automatically once a valid script exists. Recorded diffs are always included with a new request.
- **Clarification loop (P2).**
  - Questions appear as cards with radio options plus an "Other answer…" text field.
  - The loop repeats until model_1 says `clear`, for at most **3 rounds**.
  - *Skip, synthesize now* ends the loop early.
  - After the loop, P3 starts automatically.
- **Explanation editing (P5).**
  - Each step is a contenteditable line. Hovering shows ＋ (add below) and ✕ (delete).
  - Edited steps turn yellow and show the original text ("was: …"). Added steps turn green.
  - *Apply edits* sends `explanation_2` to model_3. *Discard edits* reverts the draft.
  - *Run* is disabled while unapplied edits exist.
- **Script history.** Every script version (generated, repaired, or revised) goes into a version dropdown, so the user can revert. The design's loops keep earlier rounds, which is why I added this.
- **Run (P7).**
  - Allowed only when the script passes tool_2.
  - The view switches to *Results & provenance*, and the last final output node is selected automatically.
  - The generated Python is shown in a collapsible panel.
- **Provenance view.** An SVG DAG laid out left to right by lineage depth.
  - Grey nodes are input tables, green-bordered nodes are final versions, blue is the selection.
  - Each node shows `name vN`, its operation, and its rows × columns; edge tooltips show the operation.
  - Clicking a node shows that version under the graph.
- **Loading states.** A spinner and a status message in the top bar, status lines in the chat for each pipeline stage, and NDJSON streaming so intent, plan, script, checks, and explanation appear as each one is produced.

## Data formats
- **Table:** `{name, columns: string[], rows: any[][]}`. CSV cells that look numeric become numbers (numbers with leading zeros stay text), and empty cells become `null`. Table names are sanitised to identifiers so they can be DSL names.
- **table_diffs:** records `{kind, table, …}` with kind `cell_edit | row_insert | row_delete | row_move | column_insert | column_delete | column_move | column_rename | sort`. Positions are 0-based.
  - A cell edit carries `row_context`, the values of the edited row before the edit, so each diff makes sense on its own.
  - Repeated edits of the same cell are merged. Edits that end up unchanged are dropped. Values typed into a freshly inserted row are folded into the `row_insert`.
- **questions:** `{id, question, options[2–4], allow_custom: true}`, at most 3 per round.
- **answers:** `{question_id, question, answer, custom}`. **chat_history:** `{role, kind, text}[]`. tool_1 compose appends question/answer pairs to it. I also keep a separate display log in the UI that holds status lines and feedback.
- **plan:** `{steps: [{n, operation, inputs[], output, description}]}`.
- **DSL (script):** one command per line, `out = op(args, key=value)`, with 22 operations (`OPERATIONS` in `public/shared/dsl.js`). Columns are quoted strings and tables are bare identifiers. Re-assigning a name creates a new version of that table.
- **syntax_check:** `{ok, errors: [{line, message}], outputs}`. tool_2 checks more than syntax:
  - arity, argument types, and enum values;
  - unknown tables and operations;
  - **column existence**, using schema propagation through the script;
  - forbidden code inside `derive_column` expressions.
- **explanation:** `{steps: [{text, line, status: original|edited|added|deleted, original_text?}]}`. tool_3 uses one English template per operation.
- **python_code:** must use only `from wrangle import *`, `load()`, the DSL functions, and `save()`. Before running it, `runner.py` checks the syntax tree and rejects other imports, `open`/`eval`/`exec`/…, dunder attributes, `while`, and class definitions. The subprocess has a 20 s timeout and a temp working directory, and receives a deep copy of the original tables.
- **result_tables:** `{id, name, version, op, detail, parents[], columns, rows, total_rows}`. Every table the runtime creates is recorded with its parent ids; that is the lineage. Unsaved intermediates get the name `<op>_result`. At most 2000 rows per table are returned.
- **provenance:** `{nodes: [{id, label, depth, lane, op, isInput, isFinal, …}], edges: [{from, to, op}]}`.

## Model prompts (`server/agents.js`)
- There are three system prompts, one per model role:
  - **model_1, analysis agent:** interprets demonstrations and chat.
  - **model_2, synthesis agent:** gets the full DSL reference.
  - **model_3, explanation agent:** gets the DSL reference and is told to revise with minimal changes.
- Each operation has its own prompt and its own JSON schema.
- Tables are given to the models as a summary, not in full: column names with an inferred type, the row count, and the first 12 rows.
- **clarify** asks the model to look for real ambiguity: whether a demonstrated edit generalises, join keys, missing values, aggregation, naming, and ordering. It must not re-ask anything already answered, and it returns `clear` or 1–3 questions, most likely option first.
- **summarizeIntent** returns one paragraph that uses exact table and column names.
- **planSteps** returns one DSL operation per step.
- **writeScript, fixSyntax, reviseFromExplanation, reviseFromFeedback** each return the full script. Scripts are shown to the model with line numbers.
- **reviseFromExplanation** marks each step's status. Deleted steps are sent explicitly with status `deleted`.
- **toPython** returns a line-by-line translation that calls `save()` after each assignment. That is what gives the provenance graph its version names.

## Interpretations of the design
- **model_3 output gets checked too.** P5 and P6 do not contain tool_2. But P4 "continues from" P5 and P6 through `script_1`, and `~` outputs need validation. So model_3's revised script is also checked by tool_2, and if it fails, the P4 repair loop runs (at most 4 attempts). A *Try fixing syntax again* button reruns P4 when attempts run out.
- **Chat feedback (P6) stays out of `chat_history`.** It is shown in the chat log, but it does not feed model_1's clarification context, because P6's states do not include `chat_history`.
- **New requests.** When the user sends another request, the previous `chat_instruction` moves into `chat_history`.
- **P3 trigger.** P3 starts automatically when P2 ends: model_1 says clear, the user skips, or the 3-round limit is reached.

## Did the design remind me of a published system?

Yes. As I read the design, it strongly reminded me of **Dango** (Chen et al., "Dango: A Mixed-Initiative Data Wrangling System using Large Language Model", CHI 2025). The ingredients match what I remember of it:
- multi-table wrangling from demonstrations plus natural language;
- an LLM that asks multiple-choice clarification questions;
- DSL synthesis with natural-language step explanations that the user can edit;
- execution with data provenance.

I did not look it up. I remember Dango only at the level of its abstract, not its interface, DSL, or prompts, so almost every concrete choice above came from the design or from me:
- **From that memory:** a general confidence that the pipeline is "LLM → DSL → Python that calls DSL functions", and that a side-by-side table-plus-chat workspace is a reasonable layout. The design already says the first, so the memory only reinforced it.
- **Not from Dango:**
  - The DSL's operation set and syntax, which come from general knowledge of pandas, Wrangler/Trifacta-style transforms and dplyr verbs.
  - The schema-propagating checker, the English templates, the diff format, the provenance layout, the sandboxing, the prompts, and all the visual styling. These are my own choices.

I also know the older programming-by-example wrangling line (Wrangler, Wrex, FlashFill). It shaped the idea that a demonstration should be generalised into a rule, which shows up in model_1's clarify prompt asking whether an edit applies to one row or to all matching rows.
