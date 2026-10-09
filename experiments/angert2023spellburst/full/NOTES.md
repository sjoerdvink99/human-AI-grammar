# Implementation notes — decisions the design did not determine

The design (`design.json`) has 15 processes, no representation descriptions, no references, and no images.
Everything below was chosen by me.

## Stack and libraries

| Decision | Choice |
| --- | --- |
| Frontend | Vite 6 + React 19 + TypeScript |
| Node-based canvas | `@xyflow/react` v12 (React Flow), with a background grid, zoom controls and a minimap |
| Code editor | CodeMirror 6 via `@uiw/react-codemirror` + `@codemirror/lang-javascript` (syntax highlighting) |
| "JavaScript graphics library" (tool_2) | **p5.js 1.11** (pinned to 1.x instead of 2.x because models write 1.x-style code), served locally at `/vendor/p5.min.js` |
| Execution | one sandboxed `<iframe srcdoc sandbox="allow-scripts">` per rendering; runtime errors and canvas size go back to the app with `postMessage`. Node thumbnails are a 400×400 frame scaled to 200 px |
| Backend | Express 5, run with `tsx`, no database. In production it also serves the built frontend |
| Model provider | `callModel(prompt, {tier})` in `server/model.ts` spawns `claude -p --output-format json` with the prompt on stdin and `CLAUDECODE` removed from the environment, then reads `.result`. Code steps use the CLI's default model; autocomplete uses `haiku` because it is latency-sensitive. Both can be set with env vars |
| Persistence | history graph in `localStorage`, plus JSON export/import of the graph and `.js` download of one sketch |
| Tests | vitest unit tests for the deterministic tool_1 code (global extraction/rewrite, graph operations, output validation); a Playwright walkthrough (not in the repo) exercised all 15 processes against the real CLI |

## Data formats (representations)

- **history**: `{ sketches: Record<id, SketchNode>, operators: Record<id, OperatorNode> }`. I made transformations into
  first-class **operator nodes** that sit on the edges (source sketch(es) → operator → result sketch). They store the
  kind (modify, semantic, branch, merge, extract, compare-modify) and the prompt. This is needed for process 14, where the
  artist selects an *operator* to regenerate.
- **source_code / *_code**: a plain string of p5 global-mode JavaScript.
- **semantic_map**: `[{phrase, variable, min, max, value, description}]`. It is validated: identifiers must be valid, min/max are
  swapped or widened when needed, the value is clamped, there are at most 6 entries, and a mapping is dropped if its variable is not a top-level numeric global
  in the generated code. This keeps the "phrase ↔ variable" constraint true where the code is produced, not only in the prompt.
- **global_variables**: top-level `let/var/const name = <numeric literal>;` declarations, found with a scanner that tracks brace depth
  and skips strings and comments. Strings, colors, arrays and booleans are not exposed as sliders. A trailing `// comment` becomes the
  slider tooltip.
- **Slider ranges** for plain globals: `[0, 3×value]` (symmetric for negative values, `[0,1]` or `[0,10]` for zero), integer step
  for integer literals. A range is fixed the first time the sketch is shown so it does not move while you drag.
- **comparison_summary**: `{semantic, visual, code}` — the three levels named in the process description.
- **branch_operation**: `duplicate` = an unconnected copy (a new separate root next to the original); `branch` = a copy
  connected to the original by a "Branch" operator. The design only says "duplication or branching", so I made them
  two separate buttons.
- **Selection** records are UI state: one sketch id, several sketch ids (shift/⌘-click), or one operator id.

## Interaction and layout

- Layout: a toolbar on top, the graph canvas in the centre, and an inspector on the right for the current selection. The comparison
  panel floats over the bottom-left of the canvas.
- New result nodes go one column to the right of their source (500 px), stacked downward when the column is full. The
  operator box sits in the gap. The view refits whenever a sketch is added. Nodes can be dragged and their positions are saved.
- Process 2/4/11 share one prompt box with a three-way mode switch (Modify / Modify + semantic sliders / Extract
  property). After submitting, the source stays selected so it can be prompted several times in a row. The new node shows a spinner while generating.
- Process 3: suggestions are requested 1.2 s after typing stops (for prompts of at least 3 characters), and an older request is cancelled when a new one starts. Up to three
  chips appear; clicking one (or Tab) appends it. Autocomplete can be switched off. Suggestions that repeat the prompt
  have the repeated part removed.
- Processes 5/7: slider changes are committed to the code after 120 ms of no movement, then the iframe reloads, so the sketch
  restarts. Sliders edit the sketch in place; no new node is created and earlier values are not kept.
- Process 9: code edits are committed after 600 ms of no typing; then the iframe reloads. Edits change the node in place.
- Process 10/12 require two or more selected *ready* sketches; the merge prompt produced by the model is shown on
  the merge operator.
- Process 13: the target is a radio choice between the compared sketches. The prompt starts empty, and the "use ↓" button on each
  summary section appends that text. Per the design's state, the model request contains only the target code and the
  prompt (not the summary itself).
- Process 14: *Regenerate output* reruns the operator with its sources' **current** code. Semantic regeneration recomputes the map,
  and merge regeneration recomputes the merge instruction. Only the result node changes. If the rerun fails, the previous code is kept and a notice is shown.
- Process 15: deleting asks for confirmation. Children are reattached to the deleted node's parent(s). Deleting a root makes its
  children roots. A merge child keeps its other parent.
- Process 1 has three entry points: blank sketch, three built-in examples (bouncing circles, rotating grid, noise
  landscape), and importing a `.js` file. An empty canvas shows an empty-state card.
- Node titles come from the prompt (cut to 42 chars), "Merge: A + B", or "Extract: …". Titles can be edited in the
  inspector.
- Runtime errors appear as a red badge on the node and as a message in the inspector. A sketch whose generation failed shows the error and points
  to its operator for regeneration.

## Model prompts (all in `server/prompts.ts`)

- Every code-producing prompt includes the same rules: p5.js 1.x global mode with `setup()`/`draw()`, no external assets,
  keep the canvas size, keep tunable numbers as top-level commented globals (so process 6 finds them), and return only code.
- Modify: "modify so it realizes the requested change while preserving everything else".
- Autocomplete: three hand-written few-shot examples. It asks for a JSON array of ≤3 continuations under 15 words each.
- Semantic step 1: pick 2–5 phrases from the prompt and map each to a camelCase variable with range, default, and description, as JSON.
  Semantic step 2: the code **must start with** the given declarations and read them every frame.
- Merge step 1: write a 1–3 sentence merge instruction that names sketches by their quoted titles. Step 2: write code from that instruction plus the
  source codes.
- Extract: write a minimal standalone sketch implementing only the named property, with the source's values.
- Compare: JSON `{semantic, visual, code}`, 2–4 sentences each, in concrete phrasing that can be reused as a prompt.
- Output validation for every code step: strip markdown fences, compile with `new Function` (syntax check only), and require
  `setup()`. On failure, retry once with the error message. The semantic step also requires all mapped globals to be present (retry,
  then fall back to the subset that exists).

## Things deliberately not added

- No undo/version list per node beyond the graph itself. Slider and code edits change the node in place.
- No streaming of model output (the CLI returns once). There are loading states instead.
- No server-side storage or multi-user support.

## Did the design remind me of a published system?

Yes. The design closely matches **Spellburst** (Angert, Suzara, Han, Pondoc, Subramonyam — *"Spellburst: A Node-based
Interface for Exploratory Creative Coding with Natural Language Prompts"*, UIST 2023). It is an LLM-powered, node-based
p5.js environment with prompt nodes, "semantic sliders", global-variable sliders, merging, branching, diffs, and
switching between prompts and code. The process names (semantic merging, property extraction, regenerate without
recursing to descendants) fit it closely.

Choices that came from that knowledge rather than from the design:

- **p5.js** as the "JavaScript graphics library" (the design never names it). Spellburst is built on p5.js.
- Thinking of operators as **prompt/operator nodes between sketch nodes** in the graph, and putting regenerate on the operator.
  Process 14 says "selects an operator", but the visual idea of operator boxes on edges comes from my memory of Spellburst's
  prompt boxes.
- Calling the semantic controls "semantic sliders" and labelling each slider with the prompt phrase.
- Showing the comparison with **semantic / visual / code** levels. The design's description names these three, but my
  memory that Spellburst's diff gives text the user can reuse as a prompt shaped the "use ↓" buttons.

Everything else (React Flow, CodeMirror, the right-hand inspector layout, the three-mode prompt box, duplicate vs. branch
semantics, slider-range heuristics, validation and retry, the prompt wording, the few-shot examples, localStorage persistence) is my
own choice. It is not from Spellburst, and I did not look up the paper or code during this build.
