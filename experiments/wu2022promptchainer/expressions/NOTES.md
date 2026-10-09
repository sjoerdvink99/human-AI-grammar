# NOTES: decisions the design did not determine

The design gives only expressions: no goal, description, representation descriptions, references,
or images. Everything below was my choice.

## Overall interpretation
- **Processes 1–5** are the authoring tool. **Processes 6–11** are example applications built *with*
  that tool, not separate modes. The reason: they use `tool_1`/`tool_2`/`model_1` the way chain nodes
  would, and their steps (assign, decompose, select, compose, translate, execute) read like node types.
  So P6–P11 became loadable preset chains that run through the P4 executor, and every step type in them
  became a node type.
- The P4 `tool_1 execute` runs in the **browser**, not on the server, so the run can pause for the
  P11 `human select` step and so P5 can re-run part of a trace. It calls the backend only for model
  and YouTube steps.

## Stack and libraries
- Vite + React 19 + TypeScript. Express + tsx for the backend. Vitest for tests.
- `@xyflow/react` (React Flow) **v12** for the graph view. v13 was installed by default, but its
  change-set API differs, so I pinned v12.
- State: a small `useSyncExternalStore` store (no Redux or Zustand), persisted to `localStorage`.
  Export and import of `{application_goal, subtasks, chain}` as JSON.
- No CSS framework. Hand-written CSS.

## Model provider and prompts
- `server/model.ts › callModel()` is the single provider boundary. It runs `claude -p --output-format json`
  with `CLAUDECODE` deleted from the environment, `--tools ""` (no agent tools), `--no-session-persistence`,
  and an empty temp directory as cwd. The prompt goes in on stdin. Timeout is 180 s.
- `model_1` → CLI alias `sonnet` with the system prompt "You are one step inside a prompt chain… output
  only the requested content". `model_2` → `haiku` with the system prompt "strict content classifier…
  answer with only the requested label". This gives the two model roles the design distinguishes
  (P8) separate configurations.
- Node prompts are user-authored templates. The ones in the example chains are my own (see `src/presets.ts`).
- The classifier wrapper appends "Answer with exactly one of these labels: … Output only the label".
  The answer is **validated in code** against the fixed category set: exact match, or a unique
  word-boundary match. Otherwise it retries once with a corrective message, then fails the step. It never
  invents a label.
- Generative outputs: empty output is an error. "Split output into a list on" turns a generative step's
  text into a collection, so P11 `[model_1 generate]~ -> (story_spines_1)*` needs no extra split step.
- No streaming: the `claude -p` JSON mode returns whole results. Loading is shown as a pulsing status
  on nodes, the Run panel, and the tester.

## Data formats
- `Chain = {version, nodes, edges}`. Nodes carry `type` (node kind) and `data` (label, prompt, handles,
  role, op, mapOver, categories, …). Edges connect named handles (`out`, `label`, `cat:<category>`,
  prompt handle names).
- `chain_1 → chain_2` is shown as `chain.version`. It increments when `tool_1 modify` rewrites ports
  from extracted handles. Runs record the version they used and show a warning when the chain has changed since.
- Handles use `{{name}}` syntax. Handles are re-derived **on blur** (or with "Apply to ports"), not on every
  keystroke, so half-typed names don't delete edges.
- Values on edges are text, lists, or records. `null` means "branch not taken": downstream nodes are
  marked *skipped*.
- `execution_trace` = per-node `{inputs, outputs, status, error, prompts, ms, edited, carried}`.
- `youtube_query` = `{queries: string[], maxResults}` (one record for the whole list, matching the
  singular identifier in the design). `youtube_matches` = `{title, url, channel?, source}`.

## Node semantics (not in the design)
- Classifier nodes output `label` plus one gate port per category. A gate passes the primary input through
  only when that label was chosen. This is how P6/P7/P8 route on relevance and intent without an explicit select step.
- "For each item of <handle>" maps a model step over a list (P10 per-activity labels, per-destination
  photos; P11 per-point expansion). Otherwise lists are joined line by line into one prompt. Mapped calls
  run 4 at a time.
- Filter (select): keeps list items whose label is allowed. For a single item it passes the item or a
  fallback text. P8 uses the fallback "Sorry, I can't help with that." for toxic replies.
- Split: lines (removing bullets and numbering), commas, or a custom separator.
- Join: prefix + per-item template (`{{item}}` or record fields such as `{{title}}`) + separator + suffix.
- Transform (P11 `tool_2 modify`): ordered regex-replace rules, then trim. The example removes markdown
  bold and headings and collapses blank lines.
- YouTube tool without an API key returns a search-results URL per query (marked `offline`). With
  `YOUTUBE_API_KEY` it calls the YouTube Data API v3 search endpoint.
- P11 human select: the run pauses (`waiting`) and a modal shows the options as cards. Cancelling fails that step.

## Interaction and layout
- Three columns. **Left**: 1 goal → 2 subtasks (editable, reorderable, a node kind per subtask, "→ node"
  adds it to the canvas) → 3 a node palette. **Centre**: the React Flow canvas with a minimap. **Right**: tabs
  for *Node* (editor + tester) and *Run* (input, output, feedback, trace, history).
- Nodes are colour-coded by actor (model = purple or pink, tool = teal, human = orange, I/O = slate) and show
  the design operation (e.g. `model_2 assign`, `tool decompose`). After a run each node shows its status and an
  intermediate-output preview.
- P3 loop: each test is kept as a round (prompt, inputs, filled prompt, output, 👍/👎, feedback). Rounds
  made with an older prompt are marked and can be restored. The button changes to "Test again".
- P4 evaluation: 👍/👎 + free-text feedback per run. The last 30 runs are kept in history.
- P5: "Edit output" on any trace step that has downstream nodes. Text is edited directly, lists one item per line,
  records as JSON. "Run downstream" creates a new run linked to its parent. Upstream steps are marked
  *carried* (not recomputed), and the edited step is marked *edited*. Editing a classifier label also
  updates its gate ports.
- One incoming edge per input port: connecting a new one replaces the old one. Delete/Backspace removes
  the selected nodes or edges.

## Known limitations
- Runs in progress are not resumable after a page reload (they are marked as errors).
- In P11 each story point is expanded independently (the design's state holds only `story_points*`),
  so details such as character names can drift between paragraphs.
- Model latency is several seconds per call through the CLI.

## Did the design remind me of a published system?
Yes. It closely resembles **PromptChainer** (Wu et al., CHI 2022 extended abstracts, "PromptChainer:
Chaining Large Language Model Prompts through Visual Programming") and its predecessor **AI Chains**
(Wu, Terry & Cai, CHI 2022). The authoring flow (decompose a goal, build a node graph, prompts whose
`{{handles}}` become ports, test single nodes, run the chain, edit intermediate outputs and re-run
downstream) and the example chains (a music chatbot with YouTube search, a toxicity-filtered chatbot,
ads from reviews, vacation photo ideas, a story writer built on a story spine) match what I remember of that work.

Choices that came from that memory rather than from the design:
- Reading P6–P11 as *example chains built in the tool* rather than as independent modes, and turning
  their steps into node types (classifier, LLM, a JS-like tool step for split, filter, join and query, an API node).
- Using `{{curly}}` placeholders for handles extracted from the prompt text, and classifier nodes with one
  output port per category for branching.
- Showing intermediate outputs on the nodes after a run, and the separate "run downstream from an edited
  output" interaction.
- Interpreting "story spines" as the improv structure (Once upon a time / Every day / One day / Because of
  that / Until finally) in the P11 prompt, and the YouTube node as an external-API node.
- Naming P11's final step a formatting cleanup was my own guess. I don't recall what the original did there.

I did **not** consult the paper or any code. The layout, styling, data formats, model prompts,
validation rules, the human-select modal, and the per-item mapping control are my own.
