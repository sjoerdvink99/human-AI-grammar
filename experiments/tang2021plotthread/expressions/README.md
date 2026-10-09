# System X — storyline layout co-creation

![Screenshot of the rebuilt app](screenshot.webp)

A web app, built from `design.json` (a Human-AI grammar design), for authoring storyline visualizations. Each character is a line over time, and characters who meet in a scene are drawn next to each other. You edit the automatic layout with gestures and sketches. An AI agent suggests alternative layouts one action at a time. You then pick a suggestion, refine it and export it.

## Run

```bash
npm start          # http://localhost:5173  (PORT to override)
npm test           # node --test
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) on PATH and logged in. There are no npm dependencies.
Set `MODEL` (default `sonnet`) or `MODEL_TIMEOUT_MS` to change how the model is called.

## Files

| file | role |
|---|---|
| `public/shared/script.js` | `story_script` schema, validation and sample story |
| `public/shared/layout.js` | deterministic tool steps: layout engine, gesture → constraint translation, action validation/execution, sketch geometry |
| `public/render.js` | SVG rendering of a layout (main view, thumbnails, export) |
| `public/app.js` | application state named after the design identifiers; the three modes; canvas interaction |
| `server/model.mjs` | `callModel(prompt, schema)`, the **only** model-provider function (Claude Code CLI) |
| `server/agent.mjs` | `selectLayoutAction`: prompt, output schema and validation for `[model select]` |
| `server.mjs` | static server + `POST /api/select-action` |

## Design → code

### Process 1: Edit layout (mode "1 · Edit layout")
| step | code |
|---|---|
| `story_script_1` → `[tool execute]` → `initial_layout_1` | `loadScript` → `computeLayout(script, [])` (`public/app.js`, `public/shared/layout.js`) |
| `[human specify]` → `edit_gesture_1` | drag a line, double-click a line, or drag empty space (`attachInteraction`) |
| `[tool translate]` → `layout_constraint_1` | `translateGesture` (`layout.js`) |
| `[tool execute]` → `user_layout_1` | `applyGesture` → `computeLayout(script, constraints)` |
| `[human select]` → `region_1` | Region & sketch tool: drag a rectangle |
| `[human specify]` → `sketched_path_1` | draw freehand inside the region |
| `[human modify]` → `user_layout_2` | "Apply bend" → `applySketchModify` → `applySketch` |

`initial_layout_1` stays visible next to `user_layout` in the "Compare" panel.

### Process 2: AI co-creation (mode "2 · AI co-creation")
| step | code |
|---|---|
| `[human specify]` → `agent_trigger_1` | goal buttons (fewer crossings / straighter / compact / balanced) + "Run agent" |
| `[model select]` → `layout_action_1` | `runAgent` → `POST /api/select-action` → `selectLayoutAction` → `callModel` |
| `[tool execute]` → `candidate_layout_1` + `suggested_layouts_1*` | `executeAction` (`layout.js`); each result is pushed to the gallery |
| `[model select]` → `layout_action_2` → `[tool execute]` (loop) | the loop in `runAgent` continues until the step budget is used up, the model returns `stop`, or you press Stop |

### Process 3: Refine & finish (mode "3 · Refine & finish")
| step | code |
|---|---|
| `[human select]` → `chosen_layout_1` | click a suggestion → `chooseSuggestion` |
| `[human specify]` → `refinement_1` | the same gestures as process 1 |
| `[tool translate]` → `refinement_constraint_1` | `translateGesture` |
| `[tool execute]` → `refined_layout_1` | `computeLayout` |
| `[human modify]` → `final_storyline_1` | Region & sketch + "Apply bend"; then Export SVG or Export JSON |

## Story script format

```json
{ "title": "…", "timeframes": 10,
  "characters": [{ "id": "mara", "name": "Mara", "color": "#2a6fdb" }],
  "sessions":   [{ "id": "s1", "start": 0, "end": 2, "members": ["mara", "theo"], "location": "Lighthouse" }] }
```
A session covers timeframes `[start, end)`. A character can be in at most one session per timeframe; the app checks this when a script is loaded.
