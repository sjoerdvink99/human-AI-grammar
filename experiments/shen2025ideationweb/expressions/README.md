# Idea Map

![Screenshot of the rebuilt app](screenshot.webp)

A design-ideation tool built from `design.json` ("System X"). You enter a design task. The AI seeds an **idea map**, and then you and the AI grow it with standalone and derived ideas. Each derived idea records its conceptual distance from its source: a target distance for AI ideas, a measured one for your own. You can view the map as a tree, a network or a timeline, focus on the path that led to any idea, and finally choose and refine a final solution.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # deterministic tools + processes with a stubbed model
npm run check        # syntax check of all sources
```

Requirements: Node 20 or later, and the Claude Code CLI (`claude`) on the `PATH`, logged in. Every model step runs `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment, through the single function `callModel()` in `server/model.js`. Replace that function to switch provider. The optional environment variables are `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, `PORT` and `SESSION_FILE`.

The session (design task, idea map and final solution with its version history) is saved to `data/session.json`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[tool_1 compose]` design_task → initialization_prompt | `composeInitializationPrompt` — server/prompts.js |
| 1 | `[model_1 generate]~` → initial_ideas* | `generateIdeas` + `validateIdeas` — server/processes.js |
| 1 | `[tool_1 compose]` → idea_map | `composeIdeaMap` — shared/ideaMap.js |
| 2 | `[human specify]` new_creation_request | Novel / Practical / Wildcard buttons — public/index.html, public/app.js |
| 2 | `[tool_1 compose]` → new_creation_prompt | `composeNewCreationPrompt` — server/prompts.js |
| 2 | `[model_1 generate]~` → standalone_ai_idea | `process2` — server/processes.js |
| 2–5 | `[tool_1 modify]` → idea_map | `addIdea` — shared/ideaMap.js (merged server-side by `mergeMap`, server/index.js) |
| 3 | `[human specify]` human_creation_mode | Write / Sketch toggle in the "+ My idea" dialog — public/app.js |
| 3 | `[human generate]` standalone_human_idea | dialog form and sketch canvas — public/app.js; `process3` |
| 4 | `[human select]` ai_source | click a node — `select()` in public/app.js |
| 4 | `[human specify]` target_distance | slider in "Derive with AI" — `deriveAiForm` |
| 4 | `[tool_1 compose]` → analogy_prompt | `composeAnalogyPrompt` — server/prompts.js |
| 4 | `[model_1 generate]~` → derived_ai_idea | `process4` — server/processes.js |
| 5 | `[human select]` human_source | click a node |
| 5 | `[human specify]` human_reasoning_mode | Refine / Adapt / Reframe in "Derive yourself" — `deriveHumanForm` |
| 5 | `[human generate]` derived_human_idea | same form |
| 5 | `[model_2 translate]` → idea_vectors* | `embedIdeas` (separate system prompt `EMBEDDER_SYSTEM`) — server/processes.js |
| 5 | `[tool_2 evaluate]` → computed_distance | `cosineDistance` — shared/distance.js |
| 6 | `[human specify]` overview_mode | Tree / Network / Timeline toggle — public/app.js |
| 6 | `[tool_1 translate]` → overview_view | `renderOverview` — public/views.js |
| 7 | `[human select]` focused_idea | "Focus on path" — public/app.js |
| 7 | `[tool_1 extract]` → focused_path | `extractPath` — shared/ideaMap.js |
| 7 | `[tool_1 translate]` → focus_view | `renderFocus` — public/views.js |
| 8 | `[human select]` chosen_idea | "Choose as final solution" — `chooseFinal` |
| 8 | `[tool_1 extract]` → final_solution_1 | `extractFinal` — shared/ideaMap.js |
| 9 | `[human modify]` final_solution_1 → final_solution_2 | final-solution editor (`renderFinal`, public/app.js); `reviseFinal` keeps every version |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
