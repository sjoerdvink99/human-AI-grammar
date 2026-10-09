# NOTES — decisions the design did not determine

The design gave only the 14 process expressions. The name ("System X"), goal, description, process names and
descriptions, representation descriptions, references and images were all empty. Everything below is therefore my
own choice.

## Overall interpretation
- I read the 14 processes as modes of **one node-based canvas**. `*_flow (instruction graph)` became the graph of
  nodes and edges the user builds, and each process is a sub-graph of node types on that canvas, not a separate page.
- Processes that share an identifier share state. `responses_1` is the output of any Prompt node, and every
  downstream node type (inspector, evaluators, chat, downstream prompt, export) connects to it with an edge.
- The design gives no triggers, so every model process starts when the user clicks **▶ Run** on a node or
  **▶ Run all**. Running a node first runs everything upstream of it ("compose evaluation flow" → run).
- `model_1` (generation) and `model_2` (scoring and extraction) are separate roles. They have separate system
  prompts and a separate model setting (`scorer_settings.model`).

## Stack and libraries
- Vite + React 18 + TypeScript; `@xyflow/react` **v12** for the canvas (v13 was the latest, but its change API
  differs, so I pinned v12); `zustand` for state; `papaparse` for CSV; Express 5 + `tsx` for the backend; `vitest`
  for tests.
- Plots are hand-written SVG, with no charting library.
- Code evaluation runs **JavaScript** in Node's `vm` module with a 1-second timeout per response. Python was not chosen.
- The syntax highlighting for `evaluation_code (formal)` is a small regex tokenizer drawn under a transparent
  textarea, not a full editor such as CodeMirror or Monaco.

## Model provider and prompts
- `callModel()` in `server/llm.ts` is the only boundary to the model. It spawns
  `claude -p --output-format json --model <alias> --tools "" --system-prompt <…>` with `CLAUDECODE` removed from its
  environment, passes the prompt on stdin, runs in `os.tmpdir()`, has a 180 s timeout, and allows at most 4
  concurrent calls (`MAX_CONCURRENT_MODEL_CALLS`).
- The models offered are the CLI aliases `haiku`, `sonnet` and `opus`. The default is `haiku`.
- There is no temperature setting, because the CLI does not expose one. `generation_settings` holds
  **models[], responses per prompt (n), and an optional system message**.
- Default generation system prompt: "You are a helpful assistant. Answer the user message directly, …".
- Chat turns (process 12): the CLI is stateless, so the extracted history is written into the prompt as a
  `<user>…</user><assistant>…</assistant>` transcript, followed by "Continue the conversation…".
- Scorer (process 7): a rubric, the originating prompt and the response go in, and the model must reply with
  `{"score": n, "reason": …}`. Validation parses the JSON (falling back to the first number), rejects values outside
  [min, max], and retries once. If both attempts fail, the score is `null` and the raw reply is kept as a note.
- Extractor (process 8): the model must reply with `{"value": number|null}`. An explicit `null` means the value
  is absent and is not retried.
- Caching: the server keeps an in-memory cache keyed by model, system prompt, history, prompt and sample index.
  This makes the "modify and run again" loops cheap. **↻** on a Prompt or Chat node bypasses the cache, and
  **Clear cache** empties it. Nothing is persisted on the server.

## Data formats
- Template syntax: `{var}` for inputs and `{#column}` for metavariables (table columns or carried values). `\{`
  escapes a brace.
- `ResponseRecord` = { id, sourceNode, prompt, template, model, sampleIndex, vars, metavars, text, error?, history?,
  evals{nodeId → {value, kind, label, note}} }.
- Combining inputs: values from different inputs are **cross-multiplied**. Variables fed by the **same table** are
  **zipped by row**. Values carried from upstream responses must agree, so chains stay aligned.
- Upstream responses used as inputs carry their variables, plus a metavariable `__model` (hidden in the UI's
  dimension lists).
- Evaluation results: rule and ground-truth evaluators produce booleans (`categorical`). Code, LLM-score and extracted
  values are numbers (`numeric`). Code that returns a boolean is counted as 1 or 0.
- `selected_configuration` = { model?, vars (the group's values, plus variables that are constant across the group),
  evaluator, summary, nResponses }.
- Export: CSV with the columns model, sample, prompt, response, `var:*`, `meta:*`, `eval:*`, error.
- Flow save format: JSON { nodes, edges, outputs }. It is autosaved to localStorage.

## Layout, styling and interaction
- A full-screen canvas with a toolbar of node buttons grouped as Inputs, Generate, Evaluate and View, plus Run all,
  example flows, Save/Open/New and Clear cache.
- Each node has a coloured top border by category (blue inputs, purple prompts, orange rule/code evaluators,
  pink LLM evaluators, green views), a header with ▶ Run and ✕, a progress bar and an inline error.
- Variable inputs appear as labelled handles `{var}` on the left of a node. They are created automatically from the
  template text. Outputs are on the right, and a Table node has one output handle per column. Each target handle
  accepts one edge. A `responses` input accepts only nodes that produce responses.
- Inspector (process 2): grouped list or table, group by model or any variable, text search with highlighting,
  a toggle for score badges, and export. It is available as a node on the canvas and as a modal (**Inspect** / **Expand**).
- Plots: categorical scores are horizontal pass-rate bars. Numeric scores are horizontal box plots with points and
  the mean. Options are group by, split by (colour) and score selection.
- Refinement comparison (process 10): each Plot node keeps up to 10 snapshots of distinct evaluated runs. "Compare
  with" shows the earlier run and the current one side by side on a shared scale.
- Selecting a configuration (process 13): click a plot row to list its responses with their scores, then press
  "✓ Select this configuration". A floating panel shows the configuration and can copy it as JSON.
- Ground-truth evaluator: operator (contains, equals, starts with), the column, and an option to "ignore case,
  spaces and punctuation".
- Four example flows are included, and a starter example loads on the first visit. They only pre-fill the
  canvas; they add no steps.

## Not added
- No steps outside the design were added. Persistence (localStorage, the server cache) and the example flows are
  infrastructure, not grammar steps.

## Did the design remind me of a published system?
Yes. The combination is very recognisable as **ChainForge** (Arawjo et al., CHI 2024), an open-source visual
toolkit for prompt engineering and LLM hypothesis testing. That combination is: a prompt flow as a graph,
prompt templates × input values × several models, a response inspector, simple, code and LLM evaluators,
tabular data with ground truth, nested templates, a chat-turn node, chaining, comparing plots across runs, and
export to a spreadsheet. I did not look it up; this comes from memory.

Choices that came from that knowledge rather than from the design:
- The whole metaphor of a **node-and-edge canvas** with node types named *TextFields*, *Tabular Data*, *Prompt*,
  *Chat Turn*, *Simple Evaluator*, *Code Evaluator*, *LLM Scorer*, *Vis(ualizer)* and *Response Inspector*. The
  design only says `instruction graph`.
- **`{var}` template handles** appearing on the node from the template text, and **`{#var}` metavariables**
  for table columns that are not connected.
- **Cross-product** of inputs, with **row-zipping** for table columns.
- Using a **TextFields value that contains `{vars}`** to implement nested templates (process 3).
- The **Chat Turn** option "continue with the same model as each response".
- The **response inspector** with grouped list and table views and **export to a spreadsheet**.
- **Caching** responses so that re-running a flow only queries changed prompts.
- The plot types (pass-rate bars for boolean evaluators, box plots for numeric ones) and grouping by model or variable.
- Calling the LLM evaluator a "scorer" and treating value extraction as a separate LLM-evaluator mode.

Choices that are my own and do not follow ChainForge as I remember it: the snapshot and "compare with an earlier
run" mechanism for process 10, the "Select this configuration" panel for process 13, the JavaScript `vm` sandbox
(I believe ChainForge also supports Python), the Claude CLI provider, and the specific prompts.
