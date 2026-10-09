# PLAN — System X (storyline layout co-creation)

The design has no goal, descriptions, representation texts, references or images. From the identifiers
(`story_script`, `initial_layout`, `edit_gesture`, `layout_constraint`, `sketched_path`, `final_storyline`)
I interpret it as a **storyline visualization authoring tool**: a story script (characters + scenes over
time) is laid out automatically as a storyline chart (one line per character, lines grouped when characters
meet). The human edits it with gestures, and a model agent suggests layouts by picking layout actions.

## Stack (repository was empty)
- Node 20, **zero runtime dependencies**: `server.mjs` (node:http) serves static files plus one API route.
- Frontend: vanilla ES modules + SVG (`public/`).
- Layout engine shared by browser and tests: `public/shared/layout.js` (deterministic tool steps).
- Model provider behind one function: `server/model.mjs#callModel(prompt, schema)` → `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env.
- Tests: `node --test`.

## Representations
| id | type | contents | file |
|---|---|---|---|
| story_script | record | `{title, timeframes, characters:[{id,name,color}], sessions:[{id,start,end,members,location}]}` | `public/shared/script.js` (validate + sample) |
| initial_layout | visual | layout from the script with no constraints: `{orders[t][], y{char:[]}, metrics}` rendered as SVG | `layout.js#computeLayout` |
| edit_gesture | instruction spatial | `{kind:'drag'|'dblclick', char, t, y}` from pointer events on the canvas | `public/app.js` |
| layout_constraint | instruction record | `{type:'order', above, below, from, to}` / `{type:'straighten', char, from, to}` / `{type:'spacing', value}` | `layout.js#translateGesture` |
| user_layout | visual | layout computed with constraints (v1), then with sketch modification (v2) | `layout.js` + `app.js` |
| region | selection spatial | rectangle `{x0,x1,y0,y1}` drawn on canvas | `app.js` |
| sketched_path | instruction spatial | freehand polyline inside the region | `app.js` |
| agent_trigger | instruction categorical | goal: `fewer-crossings` / `straighter` / `compact` / `balanced` | `app.js` (buttons) |
| layout_action | instruction record | one constraint-shaped action chosen by the model, validated against the script | `server/agent.mjs`, `layout.js#validateAction` |
| candidate_layout | visual | layout after applying the agent's actions so far | `app.js` |
| suggested_layouts | visual* | gallery of snapshots, one per agent step | `app.js` |
| chosen_layout | visual | suggestion the human picks | `app.js` |
| refinement | instruction spatial | same gestures as edit_gesture, on the chosen layout | `app.js` |
| refinement_constraint | instruction record | translated refinement | `layout.js#translateGesture` |
| refined_layout | visual | recomputed layout | `layout.js` |
| final_storyline | visual | refined layout after sketch modification; exportable SVG | `app.js` |

## Transformations
| process | step | implementation |
|---|---|---|
| 1 | tool execute (script → initial_layout) | `computeLayout(script, [])` |
| 1 | human specify (edit_gesture) | drag a line / double-click a line in **Edit** mode |
| 1 | tool translate (→ layout_constraint) | `translateGesture(layout, script, gesture)` |
| 1 | tool execute (→ user_layout_1) | `computeLayout(script, constraints)` |
| 1 | human select (region) | **Region & sketch** tool: drag a rectangle |
| 1 | human specify (sketched_path) | draw freehand inside region |
| 1 | human modify (→ user_layout_2) | `applySketch(layout, region, path)` bends lines in region |
| 2 | human specify (agent_trigger) | goal buttons in **AI co-creation** mode |
| 2 | model select (layout_action) | `POST /api/select-action` → `selectLayoutAction` → `callModel` |
| 2 | tool execute (candidate + suggestions) | `computeLayout` with agent constraints; snapshot pushed to gallery |
| 2 | model select (loop) / tool execute | client loop for N steps (default 4) or until Stop / model says `stop` |
| 3 | human select (chosen_layout) | click a suggestion in **Refine & finish** mode |
| 3 | human specify / tool translate / tool execute | same gestures → refinement constraints → recompute |
| 3 | human modify (final_storyline) | region & sketch on refined layout; Export SVG |

## Open choices (defaults taken)
- Provider: Claude Code CLI, default model `sonnet` (override `MODEL` env).
- Persistence: in-memory + localStorage of the script; export JSON/SVG.
- Layout: three mode tabs, left sidebar (script editor + constraints), main SVG canvas, right panel (comparison thumbnails / gallery).
- Loop stop: fixed step budget (default 4), Stop button, or model returns `stop`.
