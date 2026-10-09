# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions, no representation descriptions, no references, and no images.
Every identifier (`r1` … `r25`) is anonymous, so its meaning is inferred from its role, medium, and position.
The reading below is the recommended default; I continue with it without waiting for confirmation, as the experiment requires.

## Interpretation: an AI-assisted idea map ("mind map") explorer

One `artifact graph` (`r4`) is central to eight of nine processes. It is built from a short natural-language
instruction (`r1`) by a model that generates a *collection of records* (`r3*`), then grows through model
and human additions, is exported as images, and lets the user pull node records out into an editable notebook.
The most coherent reading is a **topic → idea graph** brainstorming tool.

## Stack (repository was empty)

- One npm package; TypeScript throughout.
- Frontend: Vite + React 18. Graph view: **Cytoscape.js** (+ `cytoscape-svg` for SVG export).
- Backend: Express (run with `tsx`), stateless. All model steps go through **one function**
  `callModel()` in `server/llm.ts`, which spawns `claude -p --output-format json --json-schema …`
  with `CLAUDECODE` removed from the environment.
- Validation: `zod` on every model output (server side), plus clamping/limits in the composing tool.
- Persistence: browser `localStorage` (graph, topic, notes).
- Tests: `vitest` for the deterministic tools.

## Representations

| id | type (role medium) | inferred contents | code |
|---|---|---|---|
| r1 | instruction language | the topic / goal the user wants to explore | `topic` state, `src/App.tsx` |
| r2 | instruction language | composed prompt for initial generation | `composeInitialPrompt()` `server/prompts.ts` |
| r3* | artifact record* | idea records `{title, description, kind}` (5–8) | `IdeaRecord[]` `shared/types.ts` |
| r4 | artifact graph | idea map: nodes `{id,title,description,kind,origin,score?}` + edges `{source,target,relation,weight?}`; root = topic | `graph` state, `shared/types.ts`, `src/GraphView.tsx` |
| r5 | instruction categorical | expansion strategy: broaden / deepen / challenge / connect | `ExpandStrategy` |
| r6 | instruction language | composed prompt for whole-map expansion (topic + map + strategy) | `composeExpandPrompt()` |
| r7 | artifact record | one expansion: `{action:add|link, parentId|sourceId/targetId, title, description, kind, relation, rationale}` | `ExpansionRecord` |
| r8 | instruction categorical | node kind for a manual node: idea / question / example / counterpoint / note | `NodeKind` |
| r9 | artifact record | manual node `{kind,title,description,parentId}` | Manual form, `src/panels/ManualPanel.tsx` |
| r10 | selection record | `{nodeIds:[one node]}` the node to elaborate | selection state |
| r11 | instruction numeric | number of children (1–8) | number input |
| r12 | instruction language | composed prompt for children of the selected node | `composeChildrenPrompt()` |
| r13 | artifact record | `{parentId, children: IdeaRecord[]}` | `ChildrenRecord` |
| r14 | selection record | `{nodeIds:[one node]}` the node to attach to | selection state |
| r15 | instruction categorical | relation type: elaborates / supports / contradicts / example-of / related-to | `RelationType` |
| r16 | artifact record | human-written node `{title, description}` | Attach form |
| r17* | artifact numeric* | semantic feature vectors for the new node and the selected node | `model_2` → `vectors` |
| r18 | evaluation numeric | relevance score = cosine(new, selected) in [0,1] | `cosine()` `shared/tools.ts` |
| r19 | instruction categorical | export format: PNG / JPG / SVG | export select |
| r20 | artifact visual | rendered image of the whole map | export preview dialog |
| r21 | selection record | `{nodeIds}` current selection (branch selection helper) | selection state |
| r22 | artifact graph | induced subgraph of the selection | `extractSubgraph()` |
| r23 | artifact visual | PNG image of the subgraph | preview dialog |
| r24 | selection record | `{nodeIds:[one node]}` | selection state |
| r25 | artifact record | note `{id, nodeId, title, description, kind, neighbors, text}` extracted from the node | `notes` state, `src/panels/NotesPanel.tsx` |

## Transformations (process order)

| proc | step | implementation |
|---|---|---|
| 1 | `[tool_1 compose]` r1→r2 | `composeInitialPrompt` (server) |
| 1 | `[model_1 generate]~` r2→r3* | `POST /api/generate` → `callModel(role model_1, schema IdeaList)` |
| 1 | `[tool_1 compose]` r3*→r4 | `composeGraph()` `shared/tools.ts` |
| 2 | `[human specify]` r5 | strategy buttons, "Expand map" panel |
| 2 | `[tool_1 compose]` r6 | `composeExpandPrompt` |
| 2 | `[model_1 generate]~` r7 | `POST /api/expand` |
| 2 | `[tool_1 modify]` r4 | `applyExpansion()`; loop: "Expand again" |
| 3 | `[human specify]` r8, `[human generate]` r9, `[tool_1 modify]` | Manual node panel → `addManualNode()` |
| 4 | `[human select]` r10, `[human specify]` r11, `[tool_1 compose]` r12, `[model_1 generate]~` r13, `[tool_1 modify]` | click node; count; `POST /api/children`; `applyChildren()` |
| 5 | `[human select]` r14, `[human specify]` r15, `[human generate]` r16, `[model_2 translate]` r17*, `[tool_2 evaluate]` r18, `[tool_1 modify]` | attach form; `POST /api/vectors` (model_2 config); `cosine()`; `attachScoredNode()` |
| 6 | `[human specify]` r19, `[tool_1 translate]` r20 | format select; `cy.png/jpg/svg` |
| 7 | `[human select]` r21, `[tool_1 extract]` r22, `[tool_1 translate]` r23 | selection; `extractSubgraph()`; headless cytoscape render → PNG |
| 8 | `[human select]` r24, `[tool_1 extract]` r25 | "Extract to notes" → `extractNodeRecord()` |
| 9 | `[human modify]` r25_1→r25_2 | editable note card in Notes panel (graph is read-only context; edits do not write back, as in the design) |

## Images
None in the design.

## Open choices and defaults
- Model provider: Claude Code CLI via `callModel()`; model_1 = default model, generation prompts; model_2 = separate
  system prompt that translates texts into shared 16-dim semantic feature vectors (no embedding API available).
- Persistence: localStorage. Layout: three columns (controls | graph | inspector & notes).
- Generative output (`~`): loading states, disabled buttons, error display, zod validation, "Regenerate"/"Expand again".
