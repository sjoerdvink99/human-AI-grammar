# PLAN — System X

The design has no goal, descriptions, representation notes, references or images, so the domain
was inferred from the expressions: an **instruction graph** (r2) that steers generation of
**code** (r4, formal), code that is **executed into visual outputs** (r11*), and a **comparison
view** (r13). Recommended default interpretation (taken without waiting, per instructions):

> A step-based data-analysis assistant. The user writes an analysis task, breaks it into a graph
> of steps, and the model writes Python (pandas + matplotlib) from the steps. The model links code
> back to steps, reviews and suggests steps, code and steps stay in sync when either is edited, the
> code runs into charts, and the user can compare the current steps/code with the first version.

## Stack (empty repo → minimal)

- Backend: Node 20 + Express (`server/`). Model steps call `claude -p --output-format json`
  (CLAUDECODE removed from env, `--tools ""`, `--json-schema`) behind one function `callModel()`
  in `server/llm.js`.
- Python 3 + pandas + matplotlib for `tool_2 execute` (`server/execute.js`).
- Frontend: plain ES modules, no build (`public/`), highlight.js for code highlighting, a hand-written
  SVG layered layout for the graph.
- Deterministic tools in `shared/tools.js`, used by the browser and covered by `node:test` tests.
- Persistence: in the browser (localStorage); server is stateless.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | `task: string` (+ chosen dataset) | analysis task in natural language | public/app.js `state.task` |
| r2 | `StepGraph {nodes:[{id,text,origin,status,codeRanges}],edges:[{from,to}]}` | steps of the analysis and their dependencies | shared/tools.js, `state.graph` |
| r3 | `string` | prompt produced from the graph | `state.prompt` |
| r4 | `string` (Python) | analysis code | `state.code` |
| r5* | `[{nodeId|null, description, startLine, endLine}]` | code segments mapped to steps | `state.segments` |
| r6 | `string` | model review note telling the user how to refine steps | `state.review` |
| r7* | `string[]` | suggested next steps | `state.suggestions` |
| r8 | `string` | text span the user selected in a step | `state.selectionText` |
| r9* | `[{startLine,endLine,explanation}]` | code lines matching the selection | `state.matches` |
| r10 | highlighted code view | visual of r9 over r4 | public/app.js `renderCode` |
| r11* | PNG images (+ stdout) | figures from running code | `state.outputs` |
| r12* | `[{kind,change,...}]` | step/code changes between first and current version | `extractChanges` |
| r13 | diff view | visual of r12 | public/app.js `renderCompare` |

Versions of r2/r4 are kept in `state.history` (snapshots) so P9 can compare, and loop rounds stay available.

## Transformations

| P | step | function / component | file |
| --- | --- | --- | --- |
| 1 | human decompose | Step graph editor (add/edit/connect steps) | public/app.js |
| 1 | tool_1 translate | `translateGraphToPrompt` | shared/tools.js |
| 1 | model generate~ | `generateCode` | server/ops.js |
| 2 | model decompose~ | `decomposeCode` (auto after P1) | server/ops.js |
| 2 | tool_1 compose | `composeGraph` | shared/tools.js |
| 3 | model generate~ | `reviewSteps` (auto after P2) | server/ops.js |
| 3 | human modify | edit steps, guided by review note | public/app.js |
| 3/4/7 | model modify~ | `modifyCode` ("Update code from steps") | server/ops.js |
| 4 | model generate~ | `suggestSteps` | server/ops.js |
| 4 | human select | click a suggestion → added as step, code updated | public/app.js |
| 5 | human select | select text in a step → "Find in code" | public/app.js |
| 5 | model match | `matchSelection` | server/ops.js |
| 5 | tool_1 translate | `matchesToHighlights` + code view highlight | shared/tools.js, public/app.js |
| 6 | human modify | edit code directly, "Apply code edit" | public/app.js |
| 6 | tool_1 modify | `syncGraphAfterCodeEdit` | shared/tools.js |
| 7 | human modify → model modify~ (loop) | edit steps → "Update code from steps", repeatable | public/app.js, server/ops.js |
| 8 | tool_2 execute | `executePython` → figures gallery | server/execute.js |
| 9 | tool_1 extract | `extractChanges` | shared/tools.js |
| 9 | tool_1 translate | Compare tab (graph diff + code diff) | public/app.js |

## Images
None in the design.

## Open choices (defaults taken)
Model provider: Claude Code CLI. Persistence: localStorage. Layout: three columns (steps | code | tabs for
assistant/output/compare/prompt). Datasets: two bundled synthetic CSVs plus CSV upload.
Triggers: P2 and P3 run automatically after P1; P4, P5, P6, P7, P8, P9 run on button press.
