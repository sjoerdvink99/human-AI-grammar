# PLAN — System X

`design.json` contains 15 processes with no goal, no descriptions, no representation notes, no
references and no images. Everything below is interpreted from the *structure* of the expressions.
Per the experiment instructions, I take my recommended defaults without waiting for confirmation.

## Interpretation

The recurring pattern `formal --[tool execute]--> visual --[tool compose]--> graph` with the graph
version bumping each time (`r3_1 … r3_9`) reads as: **code is executed to produce a chart, and every
chart becomes a node in a growing graph (a version/provenance DAG)**. Humans select nodes in that
graph and branch from them, using a model to modify code from natural-language instructions, a tool
to combine charts deterministically, or a model to blend/compare several charts.

Formal medium = **Vega-Lite JSON specs** (deterministically executed in the browser by Vega, can be
combined deterministically with `hconcat`/`vconcat`/`layer`, which fits the categorical choice in
process 8). Visual = the rendered SVG chart.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | `string` (Vega-Lite JSON) | code of a starting/selected node | `src/types.ts` `Node.code` |
| r2 | `string` SVG | rendered chart of the root | `Node.svg` |
| r3 | `Graph {nodes, edges}` | the exploration DAG of chart nodes (versions 1–9 = after each process' update) | `src/types.ts`, `src/store.ts` |
| r4, r21, r25, r31, r37, r47, r49 | `string[]` node ids | selection in the graph | `store.selection` |
| r5 | `string` | NL instruction for an edit (prompt field) | `Inspector` state; saved as `Node.instruction` |
| r6, r9, r13, r27, r34, r39, r44, r48 | prompt record `{system, user}` | composed model inputs | `server/prompts.ts` |
| r7 | Vega-Lite | model-modified code | new `Node.code` |
| r8 | SVG | its chart | `Node.svg` |
| r10* / r11 | `string[]` / `string` | suggested instructions / the chosen one | `SuggestionList` |
| r12 | `WidgetSpec[]` `{name,label,kind,default,min,max,step,options}` | AI-designed widgets | `Node.widgets` |
| r14 | Vega-Lite template with `"{{name}}"` placeholders | parameterised code | `Node.template` |
| r15 | SVG | chart of instantiated template | `Node.svg` |
| r16 | widget panel UI | rendered from r12 | `WidgetPanel.tsx` |
| r17 | `Record<string, value>` | widget values | `Node.widgetValues` |
| r18 | `Literal[]` `{path,value,type}` | literals extracted from code | `src/literals.ts` |
| r19 | tweak panel UI | controls rendered from r18 | `TweakPanel.tsx` |
| r20 | `Record<path,value>` | literal overrides | `Node.literalOverrides` |
| r22 | `"hconcat" \| "vconcat" \| "layer"` | combine operator | `SelectionBar.tsx` |
| r23 / r24 | Vega-Lite / SVG | deterministic combination | `src/combine.ts` |
| r26*, r38* | Vega-Lite[] | codes of selected nodes | — |
| r28 | `string` | model-written blend instruction | `Node.instruction` |
| r29 / r30 | Vega-Lite / SVG | blended chart | node |
| r32 / r33 / r35 / r36 | code / instruction / extracted code / chart | "extract part" with AI | node |
| r40 | `Comparison {summary, points:[{text,nodeIds}]}` | model comparison of several charts | `ComparePanel.tsx` |
| r41 | `{pointIndex, nodeId}` | selected point in r40 | `ComparePanel` |
| r42 / r43 / r45 / r46 | code / instruction / modified code / chart | follow-up from comparison | node |
| r7_2 / r8_2 | regenerated code / chart | replaces node content (earlier attempts kept in `Node.history`) | node |

## Transformations (process order)

| P | step | implementation | file |
| --- | --- | --- | --- |
| 1 | tool_2 execute r1→r2 | `execute()` | `src/execute.ts` |
| 1 | tool_1 compose →r3 | `addNode()` root | `src/store.ts` |
| 2 | human select | click node in graph | `GraphView.tsx` |
| 2 | tool_1 extract | `selectedNode.code` | `Inspector.tsx` |
| 2 | human specify r5 | instruction textarea | `InstructionBox.tsx` |
| 2 | tool_1 compose r6 | `prompts.modify` | `server/prompts.ts` |
| 2 | model modify~ | `POST /api/modify` | `server/index.ts` |
| 2 | execute + compose | `execute`, `addNode(child)` | client |
| 3 | compose r9 + model generate~ r10* | `POST /api/suggest` | server |
| 3 | human select r11 → compose r5_2 | click a suggestion → it replaces the instruction text | `InstructionBox.tsx` |
| 4 | model generate~ r12 | `POST /api/widgets` step 1 | server |
| 4 | compose r13 + model generate~ r14 | step 2 (template) | server |
| 4 | execute r15, translate r16, compose r3_3 | `instantiate`+`execute`, `WidgetPanel`, `addNode` | client |
| 5 | human specify r17 → tool modify r14_2 → execute (loop) | widget change → `instantiate()` → `execute()` | `WidgetPanel.tsx`, `src/widgets.ts` |
| 6 | tool extract r18, translate r19 | `extractLiterals()`, `TweakPanel` | `src/literals.ts` |
| 7 | human specify r20 → tool modify r14_3 → execute (loop) | `applyLiterals()` | `src/literals.ts` |
| 8 | human select (≥2 nodes) + specify r22 | multi-select + operator buttons | `SelectionBar.tsx` |
| 8 | tool extract r23 → execute → compose r3_4 | `combineSpecs()` | `src/combine.ts` |
| 9 | human modify r23_2 → execute (loop) | code editor + Run | `CodeEditor` in `Inspector.tsx` |
| 10 | select ≥2, extract r26*, compose r27, model generate~ r28, model generate~ r29, execute, compose | `POST /api/blend` (two calls: `blendInstruction`, `blendCode`) | server + `SelectionBar.tsx` |
| 11 | select, extract, specify r33, compose r34, model extract~ r35, execute, compose | `POST /api/extract` | server + `InstructionBox.tsx` |
| 12 | select ≥2, extract r38*, compose r39, model extract~ r40 | `POST /api/compare` | server + `ComparePanel.tsx` |
| 13 | human select point r41, tool extract r42, specify r43, compose r44, model modify~ r45, execute, compose | `ComparePanel.tsx` → `/api/modify` | client |
| 14 | select, extract parent code + instruction, compose r48, model modify~ r7_2, execute, tool modify r3_8 | "Regenerate" → `/api/modify` + `replaceNodeContent()` | `Inspector.tsx`, `store.ts` |
| 15 | select, tool modify r3_9 | "Delete" → `deleteNode()` | `store.ts` |

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript frontend; Express (tsx) backend. Single `npm run dev`.
- Model provider: `claude -p --output-format json --tools "" --system-prompt …`, `CLAUDECODE` unset, behind `callModel()` in `server/model.ts`.
- Model output validation: JSON parse + Vega-Lite compile on the server; one automatic retry with the error.
- Graph view: `@xyflow/react` with `@dagrejs/dagre` top-to-bottom layout, SVG thumbnails in nodes.
- Code editor: CodeMirror (`@uiw/react-codemirror` + JSON language).
- Persistence: localStorage, plus export/import of the graph as JSON.
- Data: bundled sample datasets (from `vega-datasets`) served at `/data/`.
- Images: none in the design.
