# Storyline Studio

![Screenshot of the rebuilt app](screenshot.webp)

A mixed-initiative authoring tool for storyline visualizations, built from the Human-AI grammar design in
[`design.json`](design.json) ("System X"). Designers shape a storyline layout by direct manipulation; an AI
agent proposes alternative layouts that resemble the designer's layout; the designer picks one, refines it and styles it.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. All model calls go through it.

```bash
npm install
npm run dev          # Express API on :8787 + Vite on http://localhost:5173
# or
npm start            # builds and serves everything on http://localhost:8787
```

Environment: `LLM_MODEL` (default `haiku`) chooses the model the CLI uses; `CLAUDE_BIN` overrides the CLI path.

Checks:

```bash
npm run typecheck
npm test                     # optimizer, gestures, sketch, action validation
npm run smoke:agent          # one real model call against a running server
npm run e2e -- 3             # Playwright walkthrough of all 3 processes (needs `npm run dev`)
```

### Script format

JSON `{ "title", "characters": [{ "id", "name" }], "scenes": [{ "time", "location", "characters": [ids or names] }] }`
or text lines `time | location | Name, Name` (plus an optional `title: …` line). Scenes that share a `time`
happen at the same time. Two original samples are built in.

## Design → code map

| Process | Step | Where |
| --- | --- | --- |
| 1 Initialize and shape | `[tool execute]` story_script → initial_layout | `optimizeLayout(script, [])` in `src/shared/optimizer.ts`, called in `App.tsx` (`initialLayout`) |
| 1 | `[human specify]` edit_gesture | Reorder / Bend / Straighten / Space drag tools, `StorylineView.tsx` (`onDown`/`onUp`) |
| 1 | `[tool translate]` → layout_constraint | `gestureToConstraints()` + `mergeConstraints()` in `src/shared/gestures.ts` |
| 1 | `[tool execute]` → user_layout_1 | `optimizeLayout(script, userConstraints)` in `App.tsx` (`userLayout`) |
| 1 | `[human select]` region | "Select region" tool → `region` state, `charactersInRegion()` in `src/shared/sketch.ts` |
| 1 | `[human specify]` sketched_path | "Sketch path" freehand tool → `sketchedPath` state |
| 1 | `[human modify]` → user_layout_2 | "Apply reshape" → `applyReshape()` in `App.tsx`, geometry in `applyReshapes()` (`sketch.ts`) |
| 2 Generate AI alternatives | `[human specify]` agent_trigger | "Suggest alternatives" button, `src/components/AgentPanel.tsx` |
| 2 | `[model select]` layout_action | `POST /api/agent/select-action` → `selectLayoutAction()` (`server/agent.ts`) → `callModel()` (`server/llm.ts`); validated by `validateAction()` (`src/shared/action.ts`) |
| 2 | `[tool execute]` → candidate_layout + suggested_layouts* | `runAgent()` in `App.tsx`: `optimizeLayout(script, reference.constraints + action)` and append to `suggestions` |
| 2 | loop (model select ↔ tool execute) | `runAgent()` loop until the action limit (default 15) |
| 3 Select and refine | `[human select]` chosen_layout | click a card in `src/components/SuggestionGallery.tsx` → `choose()` |
| 3 | `[human specify]` refinement | same drag tools on the chosen layout → `onRefineGesture()` |
| 3 | `[tool translate]` → refinement_constraint | `gestureToConstraints()` |
| 3 | `[tool execute]` → refined_layout | `optimizeLayout(script, chosen.constraints + refineConstraints)` (`refinedLayout`) |
| 3 | `[human modify]` → final_storyline | `src/components/StylePanel.tsx`: line colour/width/dash, relationships (twine/band), icons, images, text; SVG/PNG export |

The model provider is isolated in `server/llm.ts` (`callModel`): it runs
`claude -p --output-format json --json-schema … --tools "" --no-session-persistence` with `CLAUDECODE` removed
from the environment. Replace that one function to use another provider.
