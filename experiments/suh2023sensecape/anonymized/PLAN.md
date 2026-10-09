# PLAN — System X

The design (`design.json`) has 22 processes, no goal, no descriptions, no representation
descriptions, no references and no images. Every meaning below is therefore inferred from the
structure of the expressions alone, and was taken as the default without waiting for confirmation.

## Interpretation

`r1` is the one artifact every process revolves around: a **graph of text nodes on a canvas**.
Humans add text (P1), models answer/expand nodes (P2–P5, P11), and new nodes are attached to the
graph by tools (`[tool modify]`). `r5` (a model answer) is further processed into several
summaries (P7) that the user can switch between with a numeric control (P8) or per node (P9).
`r33` is a second graph — a **hierarchy of canvases** — with its own editing operations
(P15–P22). The resulting app is a "branching LLM canvas with a canvas hierarchy".

## Stack (default chosen)

- Vite + React 18 + TypeScript frontend, `@xyflow/react` for node-link canvases, `zustand` store
  persisted to `localStorage`.
- Express backend (run with `tsx`) exposing one endpoint per model operation.
- All model calls go through `callModel()` in `server/model.ts`, which shells out to
  `claude -p --output-format json` (CLAUDECODE removed from env). `model_1` = `sonnet` with a
  prose "answerer" system prompt; `model_2` = `haiku` with a structured-output "structurer" system
  prompt and `--json-schema`.
- Vitest for the deterministic tool functions.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | `Canvas` graph (`nodes`, `edges`) | the active canvas: text nodes of kinds prompt/response/concept/subtopic/question/note | `src/types.ts`, `src/store.ts` |
| r2 | string | text the user types to add a node | `src/components/Composer.tsx` |
| r3, r6, r9, r12 | node id | the selected node (selection on the canvas) | `store.selectedNodeId` |
| r4 | string | prompt extracted from the selected node's text | `src/tools.ts extractPrompt` |
| r5 | response node text | model_1 answer to r4 | `server/operations.ts answer` |
| r7 / r8 | prompt / text | "elaborate" prompt and model_1 elaboration | `elaborate` |
| r10 / r11* | prompt / string[] | subtopics prompt and model_2 subtopic list | `subtopics` |
| r13 / r14* | prompt / string[] | follow-up questions prompt and list | `questions` |
| r15 / r16 | string / string | follow-up instruction about an answer and model_1 reply; kept as a thread per answer node (outside the graph, so r1 is unchanged) | `store.threads`, `followup` |
| r17* | prompts | three prompts composed from r5 | `server/operations.ts zoomLevels` |
| r18* / r19 / r20* | string[] / string / string[] | keywords / one-paragraph summary / key points of r5 | `CNode.levels` |
| r21 | number 0–3 | canvas-wide detail level slider | `Canvas.detail` |
| r22 | level enum | level selected from r21 (`keywords`/`points`/`summary`/`full`) | `src/tools.ts levelFromNumber` |
| r23 | string | the displayed text of a response at the chosen level | `src/tools.ts textAtLevel` |
| r24 | level enum | per-node level override chosen with buttons | `CNode.levelOverride` |
| r25 | text range | a span the user highlights inside an answer | `NodeCard` selection |
| r26 | concept node | extracted span as a new node linked to the answer | `src/tools.ts addConceptNode` |
| r27 / r28 / r29 | action / prompt / text | concept action (explain/example/importance), its prompt and model_1 reply | `conceptAction` |
| r30 | positions map | node layout, kept separately from the graph | `Canvas.positions` |
| r31* / r32 | string[] / string | all node texts of the canvas and a model_2 title assigned to the canvas | `canvasTitle` |
| r33 | hierarchy graph | tree of canvases (`HNode {id, parentId}`) | `store.hierarchy` |
| r34 / r35 | node id / string | node chosen to "dive into" and its text | `diveIn` |
| r36 | Canvas | the new child canvas for r35 | |
| r37 / r38* | prompt / string[] | subtopics for the dived-in topic, placed in r36 | `subtopics` (reused prompt, model_2) |
| r39 / r40 / r41 | canvas id / string / Canvas | hierarchy: add child canvas with typed topic | `HierarchyView` |
| r42 / r43 / r44 / r45 | canvas id / prompt / string / Canvas | hierarchy: model_2 proposes a broader topic, inserted as parent | `broaderTopic` |
| r46 / r47 | string / Canvas | hierarchy: new root canvas | |
| r48 / r49 | string / Canvas | hierarchy: new top level wrapping all current roots | |
| r50 / r51 | string / Canvas | after P19, add another canvas under the new top level | |
| r52 / r53 / r54 | node ids / subgraph / position | split view: box-select nodes in the parent canvas, then click a spot in the child canvas to copy them there | `SplitView` |
| r55 | canvas id | hierarchy: delete canvas (with its subtree) | |

## Transformations

| P | step | implementation |
| --- | --- | --- |
| 1 | human specify r2 → tool modify r1 | Composer "Add" → `tools.addTextNode` |
| 2 | human select node → tool extract r4 → model_1 generate r5 → tool modify r1 | node toolbar "Ask" → `extractPrompt` → `/api/answer` → `addChildNodes` (kind response), then P7 auto-runs |
| 3 | select → compose r7 → model_1 → add | "Elaborate" → `/api/elaborate` |
| 4 | select → compose r10 → model_2 list → add | "Subtopics" → `/api/subtopics` |
| 5 | select → compose r13 → model_2 list → add | "Questions" → `/api/questions` |
| 6 | human specify r15 → model_1 r16 → tool modify (loop) | follow-up box in an answer node; each round appended to `threads[nodeId]`, can repeat |
| 7 | tool compose r17* → model_2 r18*,r19,r20* | automatically after every P2 answer: `/api/zoom-levels` (three prompts in parallel) |
| 8 | human specify r21 → tool select r22 → tool extract r23 | detail slider in the canvas header → `levelFromNumber` → `textAtLevel` |
| 9 | human select r24 → tool extract r23 | K/P/S/F buttons on an answer node |
| 10 | human select span r25 → tool extract r26 → tool modify r1 | highlight text in an answer → "Extract as node" |
| 11 | select concept action r27 → compose r28 → model_1 r29 → add | concept node toolbar: Explain / Example / Why it matters → `/api/concept` |
| 12 | human modify r30 | drag nodes |
| 13 | human modify r1 | double-click to edit text, Delete key, connect handles |
| 14 | tool extract r31* → model_2 r32 → tool assign | "Suggest title" in canvas header → `/api/canvas-title` |
| 15 | select node → extract r35 → modify (new canvas r36, hierarchy r33, node links to it) → compose r37 → model_2 r38* → modify r36 | node toolbar "Dive in" |
| 16 | hierarchy: select canvas + type → new child canvas | Hierarchy panel |
| 17 | hierarchy: select canvas → compose → model_2 → new parent canvas | Hierarchy "Suggest broader topic" → `/api/broader-topic` |
| 18 | type → new root canvas | Hierarchy "New root" |
| 19 | type → new top level over all roots | Hierarchy "New top level" |
| 20 | type → add canvas under the P19 level | appears after P19 |
| 21 | box-select r52 → extract subgraph r53 → click position r54 → compose into r36 | Split view (parent + child canvas) |
| 22 | hierarchy select → delete | Hierarchy "Delete" |

## Open choices and defaults

- Provider: local Claude Code CLI (required by the experiment), swappable in `server/model.ts`.
- Persistence: browser `localStorage`; no database.
- Layout: left sidebar = hierarchy of canvases (r33); main area = active canvas (r1); header with
  title, detail slider, split-view toggle; bottom composer.
- Generative steps (`~`): node shows a spinner placeholder while pending, errors show a retry
  button, list outputs are validated against JSON schemas server-side.
