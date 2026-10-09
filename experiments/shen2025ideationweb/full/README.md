# System X — conceptual design space explorer

![Screenshot of the rebuilt app](screenshot.webp)

A graph-based tool for conceptual design. Ideas are written in the object–function–behavior–structure
(OFBS) format, created by an LLM or by the designer, and extended by analogy at adjustable distances.
Implemented from `design.json` (Human-AI grammar design); see `PLAN.md` and `NOTES.md`.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key is needed.

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm test             # unit tests (path extraction, distance, output validation)
```

Environment: `CLAUDE_MODEL` (optional model override), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`,
`EMBED_PROVIDER=local` (hashed bag-of-words embedding instead of the LLM-scored axes), `SESSION_FILE`, `PORT`.

## Using it

- Enter a design task and press **Start generation**: four ideas appear.
- **Double-click empty space**: create an independent idea — *AI creation* or *Human creation*.
- **Double-click an idea, move the mouse away, click**: the distance from the source (rings at 0.25…1) is the
  analogical distance and the click sets the new node's position. Then choose *AI analogy* or *Human reasoning*.
- **Click an idea**: its ideation path (root → idea) appears on the right and is highlighted on the canvas.
- **Click empty space**: overview of all ideas in creation order.
- In the path view, **Choose as final concept**, then refine it in the *Final concept* panel
  (edit fields, borrow elements from other ideas with **+**, save new versions, view or reload old ones).

## Design → code map

All model calls go through `server/llm.ts` (`runModel` / `callModel` for model_1, `embedTexts` for model_2).

| Process | Step | Code |
| --- | --- | --- |
| 1 Initialize design space | `[tool_1 compose]` design_task → initialization_prompt | `composeInitializationPrompt` in `server/prompts.ts` |
| | `[model_1 generate]~` → initial_ideas (exactly 4, validated) | `callModel(…, validateInitialIdeas)` in `POST /api/initialize`, `server/routes.ts` |
| | `[tool_1 compose]` → idea_map | `composeIdeaMap` in `server/store.ts` |
| 2 Create standalone AI idea | `[human specify]` new_creation_request | *AI creation* in `CreatePopover`, `client/src/Popovers.tsx` |
| | `[tool_1 compose]` → new_creation_prompt | `composeNewCreationPrompt` |
| | `[model_1 generate]~` → standalone_ai_idea | `POST /api/ideas/standalone-ai` |
| | `[tool_1 modify]` → idea_map | `addIdea` (no edge) |
| 3 Create standalone human idea | `[human specify]` human_creation_mode | *Human creation* toggle in `CreatePopover` |
| | `[human generate]` standalone_human_idea | `IdeaForm`, `client/src/IdeaForm.tsx` |
| | `[tool_1 modify]` | `POST /api/ideas/standalone-human` → `addIdea` |
| 4 Extend with AI analogy | `[human select]` ai_source | node double-click in `client/src/Canvas.tsx` |
| | `[human specify]` target_distance | drag distance in `Canvas.tsx` (`DISTANCE_SCALE`), slider in `ExtendPopover` |
| | `[tool_1 compose]` → analogy_prompt | `composeAnalogyPrompt` |
| | `[model_1 generate]~` → derived_ai_idea | `POST /api/ideas/derive-ai` |
| | `[tool_1 modify]` | `addIdea` + edge weighted by target distance |
| 5 Extend with human analogy | `[human select]` human_source | node double-click in `Canvas.tsx` |
| | `[human specify]` human_reasoning_mode | *Human reasoning* toggle in `ExtendPopover` |
| | `[human generate]` derived_human_idea | `IdeaForm` |
| | `[model_2 translate]` → idea_vectors | `embedTexts` in `server/llm.ts` |
| | `[tool_2 evaluate]` → computed_distance | `weightedAnalogicalDistance` in `server/distance.ts` |
| | `[tool_1 modify]` | `POST /api/ideas/derive-human` → `addIdea` + edge weighted by computed distance |
| 6 Review all ideas | `[human specify]` overview_mode | background click in `Canvas.tsx` → `App.tsx` |
| | `[tool_1 translate]` → overview_view | `OverviewPanel`, `client/src/Panels.tsx` |
| 7 Review a selected path | `[human select]` focused_idea | node click in `Canvas.tsx` |
| | `[tool_1 extract]` → focused_path | `extractPath` in `shared/graph.ts` |
| | `[tool_1 translate]` → focus_view | `FocusPanel` + path highlighting in `Canvas.tsx` |
| 8 Choose final concept | `[human select]` chosen_idea | *Choose as final concept* in `FocusPanel` |
| | `[tool_1 extract]` → final_solution_1 | `extractFinalSolution` in `server/store.ts` (`POST /api/final`) |
| 9 Refine final concept | `[human modify]` → final_solution_2… | `FinalPanel`, `saveFinalVersion` (`PUT /api/final`), all versions kept |
