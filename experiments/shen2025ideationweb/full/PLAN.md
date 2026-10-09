# PLAN — System X (conceptual design idea graph)

Design loaded from `design.json` (9 processes, no references, no images). The repository was empty,
so the stack is proposed below and taken as the default without waiting for confirmation.

## Stack (default chosen)

- **Frontend:** Vite + React 18 + TypeScript, custom SVG node-link canvas (no graph library).
- **Backend:** Node 20 + Express, TypeScript run with `tsx`.
- **Models:** every model step goes through `server/llm.ts`:
  - `callModel(prompt, schemaHint)` → model_1 (large language model) via `claude -p --output-format json`,
    spawned with `CLAUDECODE` removed from the environment. Swapping the provider = editing this one function.
  - `embedTexts(texts)` → model_2 (text embedding model). No embedding API is available, so the default
    provider asks the same CLI to place each text on a fixed set of 32 named semantic axes (0–1), which
    yields a fixed-length vector per text. A local hashed bag-of-words provider (`EMBED_PROVIDER=local`)
    is the fallback when the CLI fails.
- **Persistence:** a single JSON session file in `data/session.json` (one design space at a time, with reset).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| design_task | `string` | conceptual design problem | `shared/types.ts`, `client/src/App.tsx` |
| initialization_prompt | `string` | prompt asking for four distinct OFBS ideas | `server/prompts.ts` |
| initial_ideas | `OFBS[]` (exactly 4, validated) | object/function/behavior/structure | `server/prompts.ts`, `server/routes.ts` |
| idea_map | `IdeaMap {ideas: Idea[], edges: Edge[]}` | all ideas + weighted directed derivation edges | `shared/types.ts`, `server/store.ts` |
| new_creation_request | `'ai'` choice in the create popover | request for another independent idea | `client/src/CreatePopover.tsx` |
| new_creation_prompt | `string` | prompt for one new independent idea | `server/prompts.ts` |
| standalone_ai_idea | `OFBS` | generated, unconnected | `server/routes.ts` |
| human_creation_mode | `'human'` toggle in create popover | switch to manual entry | `client/src/CreatePopover.tsx` |
| standalone_human_idea | `OFBS` form | unconnected, written by designer | `client/src/IdeaForm.tsx` |
| ai_source | `ideaId` | source for AI analogy | `client/src/App.tsx` (`extendSource`) |
| target_distance | `number` 0–1 | set by dragging away from the source | `client/src/Canvas.tsx` |
| analogy_prompt | `string` | prompt for a related idea at the distance | `server/prompts.ts` |
| derived_ai_idea | `OFBS` | linked to its source, edge weight = target distance | `server/routes.ts` |
| human_source | `ideaId` | source for a human analogy | `client/src/App.tsx` |
| human_reasoning_mode | `'human'` toggle in extend popover | switch to manual derived idea | `client/src/ExtendPopover.tsx` |
| derived_human_idea | `OFBS` form | written by designer | `client/src/IdeaForm.tsx` |
| idea_vectors | `number[][]` (8 vectors: 4 fields × 2 ideas) | embeddings | `server/llm.ts` (`embedTexts`) |
| computed_distance | `number` 0–1 | weighted per-field cosine distance | `server/distance.ts` |
| overview_mode | panel mode `'overview'` | click on empty canvas | `client/src/App.tsx` |
| overview_view | list in creation order | all ideas | `client/src/OverviewPanel.tsx` |
| focused_idea | `ideaId` | clicked node | `client/src/App.tsx` |
| focused_path | `Idea[]` root→node | ancestors chain | `shared/graph.ts` (`extractPath`) |
| focus_view | ordered history + canvas highlight | | `client/src/FocusPanel.tsx`, `Canvas.tsx` |
| chosen_idea | `ideaId` | picked as final | `client/src/FocusPanel.tsx` |
| final_solution | `FinalSolution {version, ofbs, notes, sourceIdeaId}` with version history | | `server/store.ts`, `client/src/FinalPanel.tsx` |

## Transformations (process order)

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| 1 | tool_1 compose | `composeInitializationPrompt(task)` | `server/prompts.ts` |
| 1 | model_1 generate~ | `callModel` → validate 4 OFBS ideas | `server/routes.ts POST /api/initialize` |
| 1 | tool_1 compose | `composeIdeaMap(ideas)` (four nodes, no edges) | `server/store.ts` |
| 2 | human specify | double-click empty canvas → "AI idea" | `CreatePopover.tsx` |
| 2 | tool_1 compose | `composeNewCreationPrompt(task, map)` | `server/prompts.ts` |
| 2 | model_1 generate~ | `callModel` → one OFBS | `POST /api/ideas/standalone-ai` |
| 2 | tool_1 modify | `addIdea` (no edge) | `server/store.ts` |
| 3 | human specify | double-click empty canvas → "Write my own" | `CreatePopover.tsx` |
| 3 | human generate | four-field form | `IdeaForm.tsx` |
| 3 | tool_1 modify | `addIdea` | `POST /api/ideas/standalone-human` |
| 4 | human select | double-click a node | `Canvas.tsx` |
| 4 | human specify | drag away from it; length → target distance | `Canvas.tsx` |
| 4 | tool_1 compose | `composeAnalogyPrompt(task, source, d)` | `server/prompts.ts` |
| 4 | model_1 generate~ | `callModel` → one OFBS | `POST /api/ideas/derive-ai` |
| 4 | tool_1 modify | `addIdea` + weighted edge (target distance) | `server/store.ts` |
| 5 | human select | double-click a node (same gesture) | `Canvas.tsx` |
| 5 | human specify | "Write my own" toggle in extend popover | `ExtendPopover.tsx` |
| 5 | human generate | four-field form | `IdeaForm.tsx` |
| 5 | model_2 translate | `embedTexts` of both ideas' fields | `server/llm.ts` |
| 5 | tool_2 evaluate | `weightedAnalogicalDistance` | `server/distance.ts` |
| 5 | tool_1 modify | `addIdea` + weighted edge (computed distance) | `POST /api/ideas/derive-human` |
| 6 | human specify | single click on empty canvas | `Canvas.tsx` |
| 6 | tool_1 translate | overview list in creation order | `OverviewPanel.tsx` |
| 7 | human select | single click on a node | `Canvas.tsx` |
| 7 | tool_1 extract | `extractPath(map, id)` | `shared/graph.ts` |
| 7 | tool_1 translate | ordered history + highlighted path | `FocusPanel.tsx`, `Canvas.tsx` |
| 8 | human select | "Choose as final concept" in focus panel | `FocusPanel.tsx` |
| 8 | tool_1 extract | copy OFBS into `final_solution_1` | `POST /api/final` |
| 9 | human modify | edit fields, pull elements from other ideas, save → new version | `FinalPanel.tsx`, `PUT /api/final` |

## Open choices and defaults taken

- Provider: Claude Code CLI (see above). Embeddings: Claude-scored semantic axes, local fallback.
- Persistence: JSON file, single session, "New task" resets.
- Layout: full-window canvas + right side panel (overview / focus / final concept).
- Analogical distance weights: object 0.4, structure 0.3, behavior 0.2, function 0.1 (analogies keep function and change surface).
- Distance gesture: drag length 0–360 px maps linearly to 0–1.
- Paths with multiple parents cannot occur (each derived idea has exactly one source), so the path is a chain to a root.

No steps were added beyond the design.
