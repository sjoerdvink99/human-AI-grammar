# NOTES — decisions the design did not determine

The design gives only the 15 expressions. It has no goal, no system or process descriptions, no representation descriptions, no references and no images. Everything below was chosen by me.

## Domain and data formats
- **What "source code" and "rendering" are**: p5.js (v2, global mode) sketches rendered to a canvas. The design only says `artifact formal` → `[tool execute]` → `artifact visual`.
- **Execution tool (`tool_2 execute`)**: the code runs in an `<iframe sandbox="allow-scripts">` (opaque origin) and loads p5 from `/vendor/p5.min.js`. After 1.2 s the canvas is captured as a JPEG data URL, scaled to at most 400 px. If the browser has throttled animation frames, `redraw()` is called 10 times first. Runtime errors are caught with `window.onerror` and reported with line numbers. A run times out after 6.2 s. A sketch with an infinite loop can still freeze the tab; there is no worker isolation.
- **Rendering display**: the history nodes show the captured still image. The inspector shows a live, animated iframe of the same code.
- **History graph format**: `{nodes, edges}`. A node has a kind, a title, a list of versions (each `{code, rendering, createdAt}`), the index of the current version, an optional prompt, an optional semantic map, and a position. An edge has an operation and a label (the prompt). New nodes go one column to the right of their parents, and the layout moves them down to avoid overlaps. Users can drag nodes.
- **Selections** are node ids (single, or several for merge and compare). The operator selection in P14 is an edge id.
- **`branch_operation` (categorical)**: `duplicate` makes the copy a child of the selected node. `branch` makes it a sibling with the same parents. The design does not list the values.
- **Request records** (`*_request`) are the JSON bodies POSTed to `/api/*`. The modify and semantic requests also carry `lineage`, which lists the operations and prompts on the path from the root, because `history` is in the state that precedes those model steps.
- **`semantic_map`**: 2–5 dimensions `{name (JS identifier), description, lowLabel, highLabel, min, max, step, default}`. The server checks that names are identifiers, that min < max, and that the default is clamped into range.
- **`parameterized_code`**: it must start with a `// @semantic-begin` / `const SEMANTIC = {…};` / `// @semantic-end` block whose keys match the map. The server validates the block and retries once if it is wrong. Slider changes rewrite only this block (`tool_1 modify`).
- **`global_variables`**: unindented, top-level `let|var|const NAME = <number>;` lines (excluding `SEMANTIC`). Slider ranges: 0..3×|value| (mirrored for negative values; 0..10 or 0..1 when the value is 0). Whole-number values get step 1. Ranges are fixed when the controls first appear so they don't rescale while dragging. A number box allows exact values.
- **Which nodes get global controls**: only semantic (parameterized) nodes, because P6 starts from `parameterized_code`.
- **Which code is hand-editable (P9)**: only duplicate/branch nodes. Every other node's code is shown read-only, with the hint "duplicate to edit by hand".
- **In-place loops**: P5, P7 and P9 end in the same identifiers, so slider changes and code edits update the node's current version in place and create no new node.
- **Regeneration (P14)**: offered only on `modify` edges, since it re-uses `modification_prompt`. Because the step is `tool_1 modify` (not compose), the target node gets a new version, and the earlier ones stay selectable as chips in the inspector.
- **Deletion (P15)**: removes the node and all its descendants, after a confirmation dialog that gives the count.
- **Merge (P10)**: the model-written `merge_prompt` is stored as the merged node's prompt and edge label, and shown as "Merge plan (model)". There is no human review between the plan and the code, because the design has none.
- **Comparison (P12/P13)**: shown in a floating panel over the graph with the compared sketches labelled A, B, …. Clicking one selects it as the target (P13). The modification prompt sent to the model leaves out the summary, as in the design's state.
- **Validation of generated code**: the code must define `setup` or `draw`, must not use `import`/`require`, and must pass a `new Function` syntax check. On failure the model is asked once more, with the error appended.

## Model prompts and provider
- There is one prompt per model operation, in `server/prompts.js`: modify, autocomplete, semantic map, semantic code, merge plan, merge code, extract element, compare. The shared sketch rules are: a canvas of at most 600×600, no external assets, top-level numeric `let` settings (so P6 finds tunable variables).
- Code is returned in a ```javascript fence. Autocomplete and the semantic map return JSON, which is parsed tolerantly.
- Compare asks for at most 12 bullet lines in plain text. `**bold**` is stripped on the server.
- Provider: `callModel()` in `server/model.js` spawns `claude -p --output-format json --model <m> --system-prompt … --tools "" --no-session-persistence`, with `CLAUDECODE` removed from the environment and the prompt sent on stdin. The default model is `sonnet`. Autocomplete uses `haiku` for speed (`FAST_MODEL`). The timeout is 240 s.

## Interaction details
- **Autocomplete trigger (P3)**: after a 1.2 s typing pause with at least 4 characters, when the "auto-suggest" checkbox is on (the default), or on the "✨ Suggest" button. Stale requests are aborted. Up to 5 continuations are shown as chips. Clicking one (or pressing Tab for the first) appends it to the prompt; that is the compose step. Autocomplete is attached to the main modification prompt only (P3 starts from `modification_prompt`), not to the extraction or comparison prompts.
- **Semantic generation (P4)** shares the modification prompt field and is started by a second button, "⇋ Modify with sliders".
- **Generative steps (`~`)** show a dashed "generating…" ghost node with an animated edge from its parents. Several jobs can run at once. Failures appear as toasts. The new node is selected automatically when it is ready.
- **Keyboard**: ⌘/Ctrl+Enter submits a prompt, Tab accepts the first suggestion, Esc hides the suggestions. Shift, ⌘ or Ctrl + click adds a node to the selection.

## Layout and styling
- The header has the title, a hint line, a running-jobs counter, *New sketch* and *Clear*. The history graph fills the left side (React Flow, with dot background, zoom controls and a minimap). A 440 px inspector on the right changes with the selection: nothing selected → new-sketch composer; one node → node inspector; several nodes → merge/compare; edge → operator inspector.
- Each node kind has a colour badge: source grey, modified blue, semantic purple, duplicate green, merged orange, extracted teal, comparison-modify violet.
- Plain CSS on a warm light-grey background. The code editor is a textarea over a regex-highlighted `<pre>` (keywords, numbers, strings, comments); no editor library.
- There is a starter sketch: 12 coloured circles orbiting the centre.

## Libraries and persistence
- Vite + React 19 + TypeScript, `@xyflow/react` for the graph, Express for the API, `p5` served from `node_modules`, Playwright (dev) for the end-to-end walkthrough.
- The history is saved in `localStorage` (`systemx.history.v1`), with a warning if it is full. There is no server-side storage and no accounts.

## Verification
- `npm run typecheck` and `npm run build` pass. `npm test` passes (5 validator tests).
- `scripts/e2e.mjs` walked P1–P15 in headless Chromium with real CLI model calls: every step was reachable and produced output, and no node had an execution error (screenshots in `docs/`).

## Did the design remind me of a published system?
Yes. The structure strongly reminded me of **Spellburst** (Angert et al., UIST 2023), an LLM-powered node-based canvas for creative coding with p5.js. Its features include prompt-based "modify" nodes, merging sketches, "semantic sliders" whose values are written into code, global-variable sliders, branching and duplicating, and prompt autocomplete. I did not look it up; this comes from memory, and the experiment's instructions told me not to consult the original.

These choices came from that recollection rather than from the design:
- **p5.js** as the code language and **a node-link canvas of sketch versions** as the history view. The design only says formal → visual and a history graph.
- Calling the P4 controls **"semantic sliders"** and making them sliders labelled with perceptual qualities (low and high labels). The design calls them `semantic_controls: artifact visual`.
- Reading P10 as **"merge"** of sketches, where the model first writes a merge instruction and then the code. The identifiers suggest it, but the two-step plan-then-code reading matches what I remember.
- Treating P6/P7 as **automatic sliders for global variables** in the code.
- Showing **autocomplete as prompt continuations** under the prompt box.

These are my own guesses, not memories of Spellburst: the `SEMANTIC` code block format, the `duplicate`/`branch` categorical values, regeneration adding versions to a node, which nodes are hand-editable, the deletion semantics, the comparison panel, and all prompts and styling.
