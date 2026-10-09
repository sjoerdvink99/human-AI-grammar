# NOTES: decisions the design did not determine

The design contains only the seven process expressions. It has no goal, no description, no process
names or descriptions, no representation descriptions, no references, and no images. Everything
below is my own choice.

## Interpretation
- **What the system is for.** The identifiers (tables, demo_tables, table_diffs, script, python_code, result_tables, provenance) suggest a data-wrangling assistant. I read it that way: the user demonstrates edits on tables and chats a request, a model synthesizes a transformation script, and the user refines, runs, and inspects it.
- **demo_tables** are user-edited copies of input tables that demonstrate the desired change (programming by example). **table_diffs** are structured records of the edits: cell changes, added, deleted, or renamed columns, added or deleted rows, and reordering.
- **questions / answers** are multiple-choice clarifying questions with optional free text. I capped them at 3 per round.
- **intent** is a 1–4 sentence restatement of the transformation, generalized from the demonstrations. **plan** is an ordered list of `{goal, operation, inputs, output}` steps.
- **script** is written in a small wrangling DSL of my own design (17 operations, one step per line, `out = op(args)`). I read the `formal` medium plus the separate `python_code` translation to mean that the script is a DSL rather than Python.
- **syntax_check** is `{ok, errors:[{line, message}], steps}`. It is deterministic and also checks column existence by propagating schemas through the steps.
- **explanation** is one templated natural-language sentence per script line, produced deterministically, because the design makes it a `tool`. The user can edit, add, or delete sentences.
- **provenance** is a DAG with tables as nodes and script steps as edges. I derive it from the parsed script, labeled with row counts from the execution results. **table_node** is the clicked node's id.
- **model_1 / model_2 / model_3** have separate system prompts: conversational assistant, program synthesizer, and script editor. They also have separately configurable models (`MODEL_1`, `MODEL_2`, `MODEL_3`).

## Triggers and loops (the design gives none)
- Process 2 starts when you press **Send**. If model_1 returns no questions, process 3 starts automatically. **Generate script now** skips clarification.
- The process 2 loop: after you submit answers, tool_1 composes them into the history and model_1 is asked again. Code stops it after 9 answered questions in total (not only the prompt), and it is skipped when there is neither an instruction nor any demonstration.
- Process 4 runs automatically after every failed syntax check in process 3, for at most 3 repair attempts. The failed attempts are kept in a "Repair history".
- Processes 5 and 6 are buttons: **Apply explanation edits** and **Revise with feedback**.
- **Deviation kept faithful to the design:** in processes 5 and 6 the revised script goes straight to tool_3 translate, with no syntax check. Those versions are badged "not syntax-checked", and tool_3 reports lines it cannot parse inside the explanation.
- Process 7 is **Run script**. After a run, the final output table is selected automatically, and clicking any node selects that table.
- When process 3 finishes, the instruction and the intent are appended to chat_history and the instruction box is cleared. The design does not say what happens to chat_instruction afterwards.
- Every script version is kept with its own syntax_check and explanation. The **Version** menu reverts to an earlier one without recomputing anything.

## Stack and libraries
- Node 20 + Express (the only npm dependency). The front end is vanilla ES modules with no build step and no UI framework.
- Python 3 + pandas executes the generated code in a subprocess (`python3 -I server/runner.py`), with a 30 s timeout and 2000 rows returned per table. There is no stronger sandbox, so the model-generated code runs with the server user's permissions. Do not expose the server publicly.
- Model provider: the local Claude Code CLI, called through the single `callModel()` function. It uses `--json-schema` for structured output, `--tools ""` so the model cannot use tools, and `--system-prompt` per role, with `CLAUDECODE` removed from the environment. A text fallback extracts JSON from the result. `MOCK_MODEL=1` swaps in a deterministic mock, which only the tests use.
- Persistence: browser `localStorage`. The server is stateless.
- Tests: `node:test` covers the DSL, the diff and compose tools, Python execution, and a full API walkthrough with the mock. `scripts/smoke.js` and `scripts/ui-walkthrough.mjs` are live walkthroughs with the real model.

## Layout and styling
- There are three columns above one wide panel: Tables (tabs, grid, demonstration mode, list of demonstrated changes), Conversation (history, question cards, instruction box), and Script (stage indicator, intent, collapsible plan, highlighted DSL with inline errors, editable explanation, feedback, Run). The wide panel at the bottom, Results & provenance, holds the SVG DAG on the left, the selected table on the right, and the Python code in a collapsible section.
- Demonstration mode uses a dashed purple outline and contenteditable cells and headers, with × buttons to delete rows and columns and buttons to add a row or column. Added rows and columns are tinted green. Edited explanation steps are tinted yellow.
- The provenance graph uses a simple layered layout (depth = longest path from an input) with curved edges labeled by operation. Input, intermediate, and output nodes have different colors.
- Other details: a neutral grey/blue palette, system font, a dark code block with token colors, spinners and stage chips while generative steps run, and controls disabled while a model call is in flight.

## Data formats
- Table: `{name, columns: string[], rows: any[][]}`. CSV upload parses numbers as numbers and empty cells as null. Table names are sanitized to identifiers.
- Demo table: `{name, columns:[{id, name}], rows:[{id, cells}]}`, where ids point at the original column or row index (`null` means added). This lets the diff tell renames from replacements and deletions from reordering.
- Prompts include a table schema with inferred types and the first 8 rows, at most 60 diffs, and the full conversation.

## Model prompts (summarized; full text in `server/prompts.js`)
- **clarify** (model_1): ask at most 3 questions only for ambiguities that change the result (which columns or rows, missing values, join type, whether to generalize a demonstration), never repeat a question, and return `[]` if the request is clear.
- **intent** (model_1): a precise, self-contained 1–4 sentence description that generalizes the demonstrations.
- **plan** (model_2): atomic steps, one DSL operation each, with new snake_case output names.
- **script** (model_2): write the DSL for the plan. The prompt includes the DSL reference and the rules.
- **repair** (model_2): the numbered script plus the syntax errors; return the full corrected script.
- **revise from explanation** (model_3): the edited explanation, with [EDITED] and [NEW] markers, is the specification; change as little as possible.
- **revise from feedback** (model_3): the script, its explanation, and the feedback.
- **python** (model_2): pandas code with one block per DSL line that writes `tables["<out>"]`, never mutates inputs, and does no I/O or imports.

## Verification
- `npm run check` and `npm test` pass (9 tests).
- I ran a live API walkthrough of all 7 processes with the real CLI. Clarification, intent, plan, script, check, explain, feedback revision, Python, execution, and provenance all worked, and the generated scripts passed the syntax check.
- I ran a live headless-browser walkthrough of processes 1 → 2 (two clarification rounds) → 3 → 5 → 7, including node selection. Screenshots are in `docs/`.
- In the live runs no repair was needed, so the model side of process 4 was exercised only with the mock, which deliberately emits an invalid script. Process 6 was exercised through the API, not the browser.

## Did the design remind me of a published system?
Yes. The combination strongly reminded me of **Dango** (a mixed-initiative data-wrangling system using LLMs, CHI 2025). As I remember it, the user demonstrates edits on tables, the LLM asks clarifying questions, a DSL script is synthesized and explained step by step in natural language, and the script is translated to Python and executed with a data-provenance view. I did not look it up. The DSL, prompts, UI, and all code above are my own and are not taken from that system.

Choices influenced by that memory rather than by the design alone:
- Reading `demo_tables` as **edits demonstrated directly on a copy of the table**, rather than, for example, uploaded example output tables.
- Making the clarifying questions **multiple-choice with options**, rather than open questions.
- Treating `explanation` as **one editable natural-language sentence per script step** (a step-by-step view the user edits to change the program), and `script` as a **wrangling DSL** rather than SQL or Python.
- Showing provenance as a **graph of intermediate tables** that you click to inspect.

Choices not derived from that memory include the DSL's syntax and operations, the schema-propagating syntax check, the repair cap, the layout, the visual style, the version history, and the prompts.
