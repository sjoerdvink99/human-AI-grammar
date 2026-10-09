# NOTES — decisions the design did not determine

The design has six process expressions and nothing else: no goal, no system or process
descriptions, no representation descriptions, no references and no images. The expressions fix only
the roles, media, actors, operations and how the processes connect. Everything below was my choice.

## 1. Domain and meaning of every identifier

| id | design type | what I made it |
|---|---|---|
| r1 | artifact formal | the source code of a program, pasted by the user |
| r2 | label categorical | detected programming language (10 values incl. `unknown`) |
| r3 | artifact numeric | code metrics: lines, code lines, functions, branches, loops, max nesting, cyclomatic estimate |
| r4 | label categorical | complexity tier `simple / moderate / complex` |
| r5 | artifact graph | the working flowchart (typed nodes with a `code` field, labelled edges) |
| r6 | instruction record | generation settings: candidate count, detail level, layout direction, free-text focus |
| r7 | artifact graph * | candidate flowcharts from the model |
| r8 | evaluation numeric * | one 0–1 quality score per candidate, self-rated by the model in the same call |
| r9 | artifact graph | a graph of program parts drawn by the human |
| r10 | artifact formal * | the code chunks of those parts |
| r11 | selection formal * | code snippets of the flowchart nodes the user clicked |
| r12 | instruction record | grouping query: hops, max group size, objective |
| r13 | selection graph * | k-hop neighbourhoods (radius 1..hops) around each selected node |
| r14 | selection graph * | singles, pairwise unions and the union of selected nodes, connected via shortest paths and trimmed to max size |
| r15 | evaluation numeric * | weighted score from cohesion, compactness and coverage (the chosen objective is weighted 0.6, the others 0.2 each) |
| r16 | selection graph * | top 8 by score |
| r17 | selection graph | the group the user picked |

Overall reading: process 1 is static analysis, 2 is model-generated flowchart candidates with automatic
best-pick, 4 is the user switching candidates, 6 is the user editing the generation settings, 5 is a
tool-assisted "collapse these nodes into a group" refactoring loop, and 3 is a manual split of the program
into parts.

## 2. Process semantics and triggers
- **Process 1** runs automatically, debounced 250 ms after every code edit. There is no button.
- **Process 2** runs when the user clicks "Generate flowcharts". Regenerating re-runs the same step.
  Each round is kept (last 10), and a dropdown lets the user view earlier rounds. As the design specifies,
  the model's graph input is **r5_1** (the starting flowchart), not the current version. When r5_1 is
  non-empty, the prompt tells the model to improve on it.
- **r5_1** has no producer in the design. It is empty by default, and "Import starting flowchart" loads a JSON
  file as r5_1. Importing resets history and generations.
- **tool_3 select** picks the highest r8 score (ties go to the first). The result is pushed as a version tagged `r5_2`.
- **Process 4** uses a "Use this flowchart" button on each candidate card and pushes a version tagged `r5_3`.
- **Process 5**: clicking a node selects it, shift/⌘/ctrl-click adds to the selection, and the side panel switches to the "Group nodes" tab.
  "Find candidate groups" runs extract → compose → evaluate → rank together, synchronously. Hovering or clicking a
  ranked group highlights it in orange on the flowchart. "Collapse" replaces the group with one `group` node
  (its code is the concatenated member code, the members are stored on the node, and edges are rewired and deduplicated).
  The loop back to r5_2 creates a new history entry tagged `r5_2`, so earlier rounds stay available through the
  version bar and the undo/redo buttons. Groups cannot be expanded again, so undo is the way back.
- **Process 6** is the always-visible settings form above the generate button. It is editable at any time.
- **Process 3** is a separate "Decompose" mode. Clicking a code line toggles a split before that line. Parts get
  editable names. Edges in the part graph default to sequential until the user edits them: click one part, then
  another, to toggle an edge. The r5_1 flowchart and the r4 tier are shown as context. The result can be exported
  as JSON. Its state is persisted separately in localStorage. Because process 3 is defined on r5_1, the reference
  graph shown is r5_1. It is empty unless one was imported.
- Version tags (`r5_1`, `r5_2`, `r5_3`) are shown in the UI so the trace to the design stays visible.

## 3. Model step (process 2)
- Provider: local `claude` CLI, `-p --output-format json --json-schema <schema> --system-prompt <…> --tools "" --no-session-persistence`,
  with the prompt sent on stdin and `CLAUDECODE` removed from the environment. The structured output is read from `structured_output`,
  falling back to JSON extracted from `result`. The timeout is 240 s. All of this is behind `callModel()` in `server/model.ts`.
- One call returns all N candidates, so the candidates can be deliberately different from each other.
- System prompt: defines the node kinds (start, end, process, decision, loop, io, call), requires verbatim `code` per node,
  labelled decision/loop edges, short labels, unique snake_case ids, and an honest 0–1 score.
- User prompt: candidate count, a node-count hint per detail level (overview 4–10, standard 8–20, detailed 15–40),
  a hint per complexity tier, layout direction, optional focus, the current r5_1 if any, then the code.
- Validation: a zod schema, then `sanitizeFlowchart` (drops duplicate ids, dangling edges and duplicate edges). Candidates
  with fewer than 2 nodes are dropped, scores are clamped to [0,1], and extra candidates are cut. Validation notes
  are shown in a collapsible "validation notes" box.
- Generative UX: the button shows elapsed seconds and an animated bar while the call runs, errors appear inline,
  and the user can regenerate.

## 4. Deterministic tools
- Language detection uses weighted regex signatures per language, and needs at least 2 points to beat `unknown`.
- Metrics are computed after stripping strings and comments, using regex counts. Nesting is measured from indentation
  for Python/Ruby and from brace depth otherwise. Cyclomatic = 1 + branches + loops (approximate).
- Tier thresholds: points come from cyclomatic (>8, >20), code lines (>40, >150), nesting (>2, >4) and functions (>8).
  ≥4 points is complex and ≥2 is moderate.

## 5. Stack, layout and styling
- Vite + React 19 + TypeScript, Express 5 run with tsx, zod, `@dagrejs/dagre` for layout, `highlight.js` (common bundle, github theme),
  vitest for unit tests, and Playwright for an e2e walkthrough script.
- No state library: one `useAppState` hook. State persists in localStorage (code, r5_1, version history, r6, generations, r12).
- Layout: a header with a Workspace/Decompose switch plus Import, Export and Reset buttons. The workspace has three columns:
  code editor with analysis below | flowchart with version bar, zoom (fit by default) and legend | tabbed side panel (Generate / Group nodes).
- Code editor: a transparent textarea over a highlighted `<pre>`, with Tab inserting 4 spaces.
- Flowchart: SVG with shapes by node kind (pill for start/end, diamond for decision, parallelogram for io, hexagon for loop,
  double-sided box for call, dashed box for group, rectangle for process) in pastel fills. Selection is shown in blue and the
  group preview in orange. Hovering a node shows its code in a tooltip.
- Scores are shown as bars with two-decimal values. Metrics are shown as bars against fixed reference maxima.
- The sample program is a Python duplicate-file finder.

## 6. Additions not in the expressions (supporting, not new steps)
Import/export of flowchart JSON, undo/redo across r5 versions, a reset button, and decomposition export.
None of these adds a transformation between representations; they are persistence and navigation.

## 7. Did the design remind me of a published system?
Not while I was building. Without names or descriptions, I chose the code-to-flowchart reading because "formal
artifact + graph artifact + candidates with scores" fits it cleanly. No choice in this app came from knowledge
of a specific published system. The flowchart shape conventions are standard ISO-style flowchart symbols,
not any system's.

While writing these notes I noticed that a different reading fits the expressions at least as well,
possibly better: **interactive molecular design**. On this reading, r1 is a SMILES string (formal), tool_1 matches
substructures (categorical), tool_2 extracts numeric descriptors, tool_3 assigns a property class, the model
generates candidate molecular graphs with predicted scores, the human decomposes a molecule into a
fragment graph plus SMILES fragments, and process 5 is fragment-based editing (select SMILES substrings, specify
constraints, extract/compose/evaluate/rank substructures, pick one, edit the molecule). This resembles the
general family of chemist-in-the-loop generative molecule design tools, but I cannot name one specific system
with confidence. I did **not** switch to that reading, and no choice in the app was influenced by it.
