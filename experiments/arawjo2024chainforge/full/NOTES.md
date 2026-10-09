# NOTES — decisions the design did not determine

The design gave process expressions, process descriptions, a goal, and a system description. It had **no representation descriptions, no references, and no images**, so every content decision below was mine.

## Stack and libraries
- **Frontend**: Vite + React 18 + TypeScript. **Canvas**: `@xyflow/react` (React Flow v12) for the node-link dataflow editor (`prompt_flow` and the other `*_flow` graphs are its nodes and edges).
- **Charts**: hand-written SVG (`src/components/Plot.tsx`). I didn't add a chart library: I needed box plots, and a hand-written chart kept the bundle smaller.
- **Spreadsheet export**: `xlsx` (SheetJS), writing a `.xlsx` file.
- **Backend**: Express. Code evaluators run on the server: JS in `node:vm` with timeouts, Python in a `python3 -I` subprocess.
- **Tests**: `node:test` + `tsx` for the TS dataflow logic.
- **Model provider**: Claude Code CLI (`claude -p --output-format json --model <alias> --system-prompt … --tools "" --strict-mcp-config --no-session-persistence`, `CLAUDECODE` removed from env, cwd = OS temp dir). All of it sits behind `callModel()` in `server/llm.js`, with a `PROVIDERS` table so a different provider can be swapped in. A server-side limiter allows at most 4 concurrent calls, and each call times out after 180 s.
- **Models offered**: `haiku`, `sonnet`, `opus` (default haiku, to keep it cheap and fast).
- **Persistence**: the flow (with results) is autosaved to `localStorage`, and can be saved to or loaded from a JSON file. There is no database.

## Mapping the grammar to node types
The design says "input, generation, evaluation, and visualization nodes" and mentions TextFields and Chat Turn nodes by name. I chose this node set:
- Inputs: **TextFields** (input_values*, also used for inner_templates*), **Tabular Data** (benchmark_dataset, with CSV import and inline editing).
- Generators: **Prompt** (prompt_template, outer_template, downstream_template + generation_settings), **Chat Turn** (followup_template + chat_settings).
- Evaluators: **Simple Evaluator** (evaluation_rule / ground_truth_rule → boolean), **Code Evaluator** (evaluation_code → number), **LLM Scorer** (model_2 evaluate → number), **LLM Extractor** (model_2 extract → number).
- Visualizers: **Vis** (value_plot_settings → plot), **Inspect** (inline response_view).
- Processes 4, 6 and 10 share the Simple Evaluator. The design calls their scores `categorical`, so I implemented them as true/false verdicts.

## Data formats
- `ResponseRecord` = one filled prompt × one LLM, with `texts[]` holding the n samples. It also carries `vars`, `meta`, `assoc` (table row links), `history` (chat), `errors`, and `evals` (evaluator name → one value per sample).
- Template syntax: `{var}` makes an input handle, and `{#name}` reads metadata (e.g. table columns, `upstream LLM`).
- Combining variables: a full cartesian product across variables. The exception is values from the **same table**, which are matched row by row (`assoc` conflict check). This is how process 6 "preserves associations" between inputs and expected outputs.
- Tabular → prompt mapping: the column whose name matches the variable feeds it (otherwise the first column). All columns become metadata available to evaluators.
- Prompt chaining (process 11): each upstream sample becomes a value. Upstream variables are carried forward as variables, and the upstream LLM label becomes metadata `upstream LLM`.
- Chat Turn (process 12): each upstream sample becomes a history (`[...previous history, user prompt, assistant text]`). By default it continues with the same LLM label as the conversation; you can untick this and choose models. The CLI takes a single prompt, so `callModel` renders a multi-turn history as a tagged transcript and asks for the next assistant turn.
- Code evaluators must return a number or boolean (booleans become 1/0). Any other return type is flagged as invalid for that item.
- LLM scores are validated: the first number in the scorer output is used, and output with no number is `null`/"invalid". Extracted values use a **strict** check: the whole output must be a number (commas and quotes allowed). This lets the user see format failures and refine the instruction, which is process 8's loop.
- `selected_configuration` = `{source, config (group path such as LLM=haiku, var=value), summary (eval summary), at}`. It is shown in the top bar and can be copied as JSON.
- Export: one spreadsheet row per sample, with columns LLM, Model, Prompt, Response, Sample, `var: *`, `meta: *`, `eval: *`, and Conversation.

## Model prompts
- **model_1 generate**: the user's filled prompt, sent unchanged. The system prompt is the user's system message, or a neutral `You are a helpful assistant. Answer the user directly.` That neutral prompt replaces Claude Code's agent prompt.
- **model_2 evaluate** (`buildScoringPrompt`): "You are grading a response… Scoring criteria: <user text> … <response>…</response> … Reply with a single number only." The system prompt is "strict, consistent evaluator".
- **model_2 extract** (`buildExtractionPrompt`): "Extract information from the text below according to the instruction. Instruction: <user text> Text: <text>…</text>". There is deliberately **no** forced format, so the user's refinement loop is meaningful.
- Default scorer criteria: "Rate how helpful the response is on a scale of 1 to 10". Default extraction instruction: "Extract the single number… digits only."

## Layout and interaction
- Layout: a top bar (Run pipeline, Examples, Save, Load, Clear, selected-configuration chip), a left palette grouped by node kind, and the canvas with minimap and controls.
- Each node has a coloured kind tag, an editable name (the name is also the evaluator key in `evals`), a ▶ Run button, a progress bar (done/total calls), and error and last-run lines.
- The Prompt node shows a live count ("3 prompt(s) → 6 model call(s)") and a collapsible preview of the filled prompts before running. Model settings are edited in chips that expand: label, model, temperature, system message. **Temperature is recorded but the CLI provider cannot apply it**, and the UI says so.
- The response inspector is a modal (🔍) plus an optional inline Inspect node. It has two layouts: a grouped list (up to two nested group-by keys, with an eval summary on each group header) and a table (rows × columns chosen from LLM and variables). Eval values appear as coloured badges beside each response.
- **Run pipeline** runs every node in topological order. Run results are written to an overlay as well as React state, so downstream nodes see upstream results immediately.
- Process 10 comparison: each evaluator keeps its last 5 runs. A "compare with" select draws the current and an earlier run's plots on a shared axis.
- Plots: boolean scores are drawn as a "% true" bar per group, and numeric scores as box plot + jittered points per group (hover shows mean, median and n). Invalid values are counted and shown.
- Process 13 selection: a "★ select" link on any group header in the inspector.
- Examples: basic comparison (two system-prompt variants), ground-truth arithmetic benchmark, nested templates + code evaluator.

## Steps not implemented exactly as written
- Process 1 writes `[tool compose]` after `[human compose]`. Prompt composition runs in the browser (`src/lib/flow.ts`), which is deterministic code, not on the server.
- No streaming of individual tokens. Progress is reported per completed call.

## Did the design remind me of a published system?
Yes. The design strongly resembles **ChainForge** (Arawjo et al., CHI 2024): a visual programming environment for prompt engineering and LLM hypothesis testing. The node names "TextFields" and "Chat Turn" in the process descriptions, the process names "opportunistic exploration" and "limited evaluation", and the comparison of prompts × models × settings all match my memory of that paper. I did not look it up.

Choices that came from my memory of ChainForge rather than from the design:
- The node vocabulary beyond what the design names: "Tabular Data", "Simple Evaluator", "Code Evaluator", "LLM Scorer", "Vis", "Inspect" nodes, and the left-to-right handle style.
- `{var}` template syntax, and `{#var}` for metavariables (table columns carried along as metadata).
- Columns of one table being kept together (not crossed), and "Expected"-style ground-truth columns used by an evaluator.
- The "continue with the same model" option on Chat Turn.
- An inspector with grouped-list vs table layouts, and group-by on LLM and variables.
- Comparing several "LLMs" that are the same model with different settings, distinguished by label.
- Export to an Excel spreadsheet.
- An evaluator function named `evaluate(response)` with `response.text` / `response.var` / `response.meta`.

Choices I believe are my own rather than ChainForge's (or that I don't recall it having): the run-history "compare with earlier run" view for process 10, the "★ select" configuration chip for process 13, the strict numeric format check with the per-row extraction table for process 8, the Run-pipeline topological executor, and the box/strip SVG plots.
