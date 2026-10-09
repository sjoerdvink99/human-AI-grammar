# NOTES — decisions the design did not determine

`design.json` contains only the nine process expressions. There is no goal, no descriptions
(for the system or for any process), no representation descriptions, no references, and no
images. So almost everything beyond which steps exist and in what order was my choice.

## Domain and interpretation
- **Domain:** Python data analysis. The design has a `formal` code artifact that is executed and produces `plots_1: artifact visual*`, which points to analysis or plotting code. I chose pandas + matplotlib, with a DataFrame `df` preloaded from a CSV.
- **Dataset:** I bundled a synthetic `data/city_weather.csv` (5 cities × 366 days: temperature, precipitation, humidity, wind), generated for this project. You can also upload a CSV. The design does not mention data at all.
- **task_1** is a free-text "Task" field. **prompt_tree** is an outline of steps with unlimited depth. The root is implicit; its children are the top-level steps.
- **[human decompose]:** written by hand in an outline editor. Enter adds a sibling, Tab indents, Shift+Tab outdents, Backspace on an empty step deletes it, and there are buttons to add a sub-step or delete a step. The model does not help with this step.
- **generation_prompt_1** is built deterministically from the task, a numbered outline, the dataset schema (column names, inferred dtypes, example values, first rows) and coding conventions. It is shown read-only in a "Generation prompt" tab.
- **step_mappings_1** = `{step, startLine, endLine, nodeId|null, parentId|null}`. If a code segment matches no step, compose adds it to the tree as a new step marked "inferred from code", placed under `parentId` in line order. Each step shows its linked line ranges as `L5–9` badges, and hovering a step highlights those lines in the code.
- **Process 2 trigger:** it runs automatically right after process 1, because it continues from process 1's output and has no human step in between.
- **completion_1:** I read this as autocomplete for the focused step. It is requested with the ✨ button or Ctrl/⌘+Space, appears as ghost text below the step, and is accepted with Tab or the Accept button or dismissed with Esc. It is limited to about 25 words. On an empty step it proposes a whole next step. Once accepted, the text can be edited freely; that editing is the `[human modify]`.
- **[model modify] trigger (processes 3, 4, 7):** an explicit "Update code from steps" button. It turns orange when the tree differs from the tree the code was last synced to. Picking a recommendation runs model modify immediately, because in process 4 the select step leads straight into modify. The prompt sends the previous outline, the new outline and the current code, and asks for minimal changes.
- **recommendations_1:** 4 next-step suggestions, each one sentence of at most 20 words, shown as clickable chips. A picked suggestion is inserted after the focused step, or at the end of the tree if no step is focused, and tagged "recommended".
- **selected_phrase_1:** the text you select inside a step's text field. A "Find '…' in code" button appears next to it.
- **correspondences_1** = `{startLine, endLine, explanation}`. Model output is validated: line numbers outside the code are dropped. **highlight_view_1** shows the code with the matching lines in yellow and a panel listing each region with its explanation. The design does not mark model match with `~`, so it has no regenerate control.
- **Process 6 (tool_1 modify):** a deterministic LCS line diff between the old and new code, run on save. It shifts each step's linked line ranges. A step whose lines were changed is flagged `code-changed` (purple), and one whose lines were all deleted is flagged `orphaned` (red). Added code that is not linked to any step becomes a new top-level step labelled "Manual code edit (lines a–b): <first line>".
- **Process 7 loop:** the process ends in the same identifiers it started with (`prompt_tree_5 + code_4`). I read that as a repeatable round: you edit steps, the model updates the code, and tree and code are back in sync for the next round. This is literally the same button as in process 3. Every round is saved as a version. The alternative reading, that the model edits the tree back, did not seem useful.
- After every model modify, the same line-diff tool shifts the existing line links so they stay roughly correct. New steps added this way get no line links until the code is regenerated; phrase matching (process 5) still works for them. I chose not to re-run decompose here, because the design does not include it in those processes.
- **Process 8 trigger:** a "▶ Run" button. Code also runs automatically after each generate or modify, so plots stay current. Execution uses `python3 -I` with the Agg backend and `plt.show` disabled, saves every open figure as a PNG, and has a 60 s timeout. Printed output and errors are shown too. Plots appear in a gallery, and clicking one opens a lightbox.
- **Process 9:** compares the first version (`prompt_tree_1`/`code_1`) with the latest one by default. Two dropdowns let you compare any pair of versions. Steps are matched by node id and reported as added, removed or edited, with their outline path. Code changes are shown as unified-diff hunks. A version timeline is shown above.
- **Version log:** each generate, link, model modify and human code edit pushes `{label, tree, code, time}`. There is no restore or undo, because the design does not include one.
- **Regeneration:** "↻ Regenerate code" restarts process 1 from the current tree, after a confirmation prompt. History is kept.

## Validation of generative outputs
- All code output from the model is checked with Python's `ast.parse`. If it fails, the call is retried once with the error included; if it fails again, an error is shown. Markdown code fences are stripped.
- Decompose output: node ids that don't exist are set to null, and line ranges are clamped to the code.
- Recommendations are deduplicated and capped at 6. An empty completion or an empty recommendation list counts as an error.

## Model prompts (server/operations.ts)
One system prompt and one user prompt per operation:
- generate code (coder system prompt + the generation prompt)
- decompose (aligner system prompt; the outline with ids + line-numbered code)
- completion (autocomplete system prompt)
- modify (coder system prompt; previous outline, new outline, code)
- recommend (mentor system prompt)
- match (linker system prompt; line-numbered code)

All of them use `--json-schema` structured output.

## Libraries and stack
- Node + Express + TypeScript (run with `tsx`), Vite + React 19 + TypeScript.
- highlight.js for Python syntax colouring. It highlights each line separately, so multi-line strings can be coloured imperfectly.
- No state library: React state in `App.tsx`, saved to `localStorage`.
- The deterministic tools live in `shared/tools.ts`, are used by the client, and are unit-tested with `node:test`.
- Model provider: the `claude` CLI behind `callModel()` in `server/llm.ts` (`--tools ""`, a custom system prompt, `CLAUDECODE` unset). Uploaded CSVs are stored in `data/uploads/`.

## Layout and styling
- Three columns. Left: task, prompt tree, actions and recommendations. Center: code, with highlights and an edit mode. Right: tabs for Output (plots and printed output), History, and Generation prompt.
- Light theme. Each step has a left-border colour for its status: green = synced, amber = edited, purple = code edited by hand, red = orphaned. Inferred steps are shown in italics with tags.

## Verification
- `npm run typecheck`, `npm test` (5 tests) and `vite build` all pass.
- I called every step in processes 1–9 once against the real `claude` CLI and the Python runner through the HTTP API: generate, decompose → compose, completion → modify, recommend → select → modify, match, code edit → tool modify, execute (1 plot), and extract.
- I did not click through the UI in a real browser. I only checked that the production server serves the built page.

## Did the design remind me of a published system?
Yes, partly. A hierarchical prompt tree linked two-way to generated code, with step completions, next-step recommendations, and highlighting of the code that matches a phrase, reminded me of **CoLadder** (Yen et al., "CoLadder: Supporting Programmers with Hierarchical Code Generation in Multi-Level Abstraction", 2023/24). The task-decomposition-for-data-analysis angle also echoes Kazemitabaar et al.'s "Improving Steering and Verification in AI-Assisted Data Analysis with Interactive Task Decomposition" (UIST 2024). My memory of either paper's details is not reliable, and I did not look anything up.

Choices that probably came from that background rather than from the design:
- Showing completion_1 as inline ghost-text autocomplete of a step (instead of, say, a generated sub-tree).
- Treating recommendations_1 as "next step" suggestions inserted into the tree.
- The outline editor with indent/outdent as the decompose affordance, and status colouring on steps to show whether they are in sync with the code.
- Reading the domain as data analysis with plots. This is supported by `plots_1` in the design, but the pandas/`df` framing is influenced by the data-analysis decomposition work.

Everything else was my own default: validation, the line-diff tool for process 6, the version log and history comparison, layout, styling, and prompts.
