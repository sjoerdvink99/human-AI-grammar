# PLAN — "System X" implementation

The design has 9 processes. It has no goal, descriptions, representation descriptions, references or images. From the identifiers, I read it as a **design-ideation tool built around an idea map**. A design task seeds an AI-generated set of initial ideas, arranged as a graph. Humans and the AI then add standalone ideas and *derived* ideas: a new idea branches from a source idea at a chosen or measured conceptual distance. Users switch between overview modes, focus on the path to one idea, and finally pick an idea and edit it into a final solution.

This plan uses my recommended defaults throughout, as the experiment instructions require.

## Stack (empty repo → minimal stack)

- **Backend**: Node 20 and Express. Every model step goes through one function, `callModel()` in `server/model.js`. It runs `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment, and reads `structured_output`. To swap providers, replace that one function.
- **Frontend**: a single-page app in plain JS ES modules (no build step), with D3 (served from `node_modules`) for the graph views.
- **Persistence**: one JSON file (`data/session.json`) holding the whole session state, which is saved after every mutation.
- **Tests**: `node --test` for the deterministic tools (compose, modify, extract, distance) and for output validation. The model call is stubbed in tests.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| design_task | `string` | the design problem the user wants ideas for | `server/state.js` (`session.designTask`), `public/app.js` |
| initialization_prompt | `string` | prompt that asks for N initial ideas for design_task | `server/prompts.js#composeInitializationPrompt` |
| initial_ideas (*) | `IdeaRecord[]` (`{title, description}`), validated, 5 items | model output | `server/processes.js#process1` |
| idea_map | `{nodes: Idea[], links: {source,target,distance,kind}[]}` with a root node = design task | main artifact, shown in main view | `server/ideaMap.js` |
| new_creation_request | `'novel' \| 'practical' \| 'wildcard'` | which kind of new standalone AI idea to request | UI buttons; `server/prompts.js` |
| new_creation_prompt | `string` | prompt built from design_task, idea_map and the request | `server/prompts.js#composeNewCreationPrompt` |
| standalone_ai_idea | `IdeaRecord` | one new AI idea, not derived from another | `server/processes.js#process2` |
| human_creation_mode | `'write' \| 'sketch'` | how the human enters a standalone idea | UI toggle |
| standalone_human_idea | `IdeaRecord` (+ optional `sketch` PNG data URL) | idea entered by the human | `public/app.js` form → `POST /api/ideas/human` |
| ai_source | `{id}` → node in idea_map | the idea to derive from (AI) | UI selection on the map |
| target_distance | `number` in [0,1] (0 = near, 1 = far) | how far the derived idea should be from the source | slider |
| analogy_prompt | `string` | prompt built from idea_map (root = task), the source idea and the distance | `server/prompts.js#composeAnalogyPrompt` |
| derived_ai_idea | `IdeaRecord` + `parentId`, `distance` (target) | AI-derived idea | `server/processes.js#process4` |
| human_source | `{id}` | the idea to derive from (human) | UI selection |
| human_reasoning_mode | `'refine' \| 'adapt' \| 'reframe'` | the reasoning the human applies | UI buttons |
| derived_human_idea | `IdeaRecord` + `parentId`, `mode` | human-derived idea | form |
| idea_vectors (*) | `number[][]` (source and derived), 12 semantic dimensions each, values in [0,1] | model_2 translates ideas into vectors | `server/processes.js#embedIdeas` |
| computed_distance | `number` in [0,1] | cosine distance between the two vectors | `server/distance.js` (tool_2) |
| overview_mode | `'tree' \| 'network' \| 'timeline'` | how the whole map is drawn | UI toggle |
| overview_view | SVG | rendered overview | `public/views.js#renderOverview` |
| focused_idea | `{id}` | idea to focus on | click "Focus" |
| focused_path | `{nodes, links}` from root to focused idea, plus its direct children | extracted subgraph | `server/ideaMap.js#extractPath` (also in client) |
| focus_view | SVG/HTML | linear path view | `public/views.js#renderFocus` |
| chosen_idea | `{id}` | idea picked as final | "Choose as final" button |
| final_solution | `{title, description, sourceId, version, history[]}` | editable final solution | `server/ideaMap.js#extractFinal`; editor panel |

## Transformations, in process order

| process | step | function / component | file |
|---|---|---|---|
| 1 | tool_1 compose | `composeInitializationPrompt(designTask)` | server/prompts.js |
| 1 | model_1 generate~ | `generateIdeas(prompt, 5)` → `callModel` (schema-validated) | server/processes.js |
| 1 | tool_1 compose | `composeIdeaMap(designTask, ideas)` | server/ideaMap.js |
| 2 | human specify | buttons "Novel / Practical / Wildcard" | public/app.js |
| 2 | tool_1 compose | `composeNewCreationPrompt(task, map, request)` | server/prompts.js |
| 2 | model_1 generate~ | `generateIdeas(prompt, 1)` | server/processes.js |
| 2 | tool_1 modify | `addIdea(map, idea)` | server/ideaMap.js |
| 3 | human specify | Write/Sketch toggle | public/app.js |
| 3 | human generate | title + description form (+ sketch canvas) | public/app.js |
| 3 | tool_1 modify | `addIdea` | server/ideaMap.js |
| 4 | human select | click a node → "Derive with AI" | public/app.js |
| 4 | human specify | distance slider | public/app.js |
| 4 | tool_1 compose | `composeAnalogyPrompt(map, source, distance)` | server/prompts.js |
| 4 | model_1 generate~ | `generateIdeas(prompt, 1)` | server/processes.js |
| 4 | tool_1 modify | `addIdea(map, idea, {parentId, distance})` | server/ideaMap.js |
| 5 | human select | click a node → "Derive yourself" | public/app.js |
| 5 | human specify | Refine / Adapt / Reframe | public/app.js |
| 5 | human generate | form | public/app.js |
| 5 | model_2 translate | `embedIdeas([source, derived])` (separate prompt and schema) | server/processes.js |
| 5 | tool_2 evaluate | `cosineDistance(v1, v2)` | server/distance.js |
| 5 | tool_1 modify | `addIdea(map, idea, {parentId, distance})` | server/ideaMap.js |
| 6 | human specify | overview mode toggle | public/app.js |
| 6 | tool_1 translate | `renderOverview(map, mode)` | public/views.js |
| 7 | human select | click a node → "Focus" | public/app.js |
| 7 | tool_1 extract | `extractPath(map, id)` | public/ideaMapClient.js (same logic as server) |
| 7 | tool_1 translate | `renderFocus(path)` | public/views.js |
| 8 | human select | click a node → "Choose as final" | public/app.js |
| 8 | tool_1 extract | `extractFinal(map, id)` | server/ideaMap.js |
| 9 | human modify | final-solution editor beside the map (versions kept) | public/app.js |

Loops: processes 2–5 end back in the `idea_map` state, so their actions stay available for repeated use. Process 1 can be re-run from the same design_task ("Regenerate map").

`~` handling: every model step shows a loading state and disables its button. Outputs are validated (schema plus code checks). Failures show an error with a retry option.

## Images

None in the design.

## Open choices → defaults taken

- Model provider: the Claude Code CLI behind `callModel` (required by the experiment).
- Persistence: a single JSON session file.
- Layout: map in the centre, a side panel for actions on the selected idea, a top bar for the task and the overview mode, and a bottom drawer for the final solution.
- Number of initial ideas: 5.
- Embeddings: no embedding API is available, so model_2 is a separate Claude call that scores each idea on 12 fixed semantic dimensions. tool_2 then computes the cosine distance between the resulting vectors.
