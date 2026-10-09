# Plan — System X (storyline authoring)

Design: `design.json` (3 processes, no references, no images). Confirmation steps of the skill were
answered with my own recommended defaults (see "Open choices").

## Stack

Empty repository, so a minimal stack:

- **Frontend**: Vite + React + TypeScript, SVG rendering, no UI library.
- **Backend**: Node + Express (TypeScript via `tsx`), one endpoint per model operation.
- **Shared**: `src/shared/` — script parser, constraint-based layout optimizer (the design's *tool*),
  gesture→constraint translation, layout serialisation. Used by the browser (interactive editing)
  and by the server (prompt building and action validation).
- **Model provider**: `server/llm.ts → callModel()` runs `claude -p --output-format json --json-schema …`
  with `CLAUDECODE` removed from the environment. Swappable in one place.

## Representations

| Identifier | Type (role medium) | Contents | File |
| --- | --- | --- | --- |
| story_script | artifact record | `StoryScript {title, characters[], scenes[{id,time,location,characters[]}]}`; loaded from JSON or a line-based text format | `src/shared/types.ts`, `src/shared/script.ts` |
| initial_layout | artifact visual | `Layout` produced by the optimizer with no constraints; rendered as SVG | `src/shared/optimizer.ts`, `src/components/StorylineView.tsx` |
| edit_gesture | instruction spatial | `EditGesture {mode, character, t, fromY, toY, toT}` captured from pointer events on the canvas | `src/shared/types.ts`, `src/components/StorylineView.tsx` |
| layout_constraint | instruction record | `LayoutConstraint` = order / bend / straighten / space | `src/shared/types.ts`, `src/shared/gestures.ts` |
| user_layout | artifact visual | `Layout` = optimize(script, constraints) + applied sketch reshapes (v1 before, v2 after a sketch) | `src/App.tsx` state `userLayout` |
| region | selection spatial | rectangle `{x0,y0,x1,y1}` on the canvas | `src/shared/types.ts` |
| sketched_path | instruction spatial | freehand polyline `[{x,y}]` | `src/shared/types.ts` |
| agent_trigger | instruction categorical | `"suggest"` request (button) + action limit (default 15) | `src/components/AgentPanel.tsx` |
| layout_action | instruction record | `LayoutAction` — same schema as `LayoutConstraint` plus a rationale; produced by the model, validated in code | `src/shared/types.ts`, `server/agent.ts` |
| candidate_layout | artifact visual | `Layout` after applying the latest action | `src/App.tsx` (agent loop) |
| suggested_layouts | artifact visual* | gallery of every candidate | `src/components/SuggestionGallery.tsx` |
| chosen_layout | artifact visual | the suggestion picked in the gallery | `src/App.tsx` state `chosenLayout` |
| refinement | instruction spatial | same gesture type as edit_gesture, on the chosen layout | `src/components/StorylineView.tsx` |
| refinement_constraint | instruction record | `LayoutConstraint` | `src/shared/gestures.ts` |
| refined_layout | artifact visual | optimize(script, chosen.constraints + refinement constraints) | `src/App.tsx` |
| final_storyline | artifact visual | refined layout + `StyleLayer {lineStyles, relationships, icons, images, texts}`; exportable SVG/PNG | `src/components/StylePanel.tsx` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | tool execute (script → initial_layout) | `optimizeLayout(script, [])` | `src/shared/optimizer.ts` |
| 1 | human specify (edit_gesture) | Reorder / Bend / Straighten / Space drag tools on the canvas | `src/components/StorylineView.tsx` |
| 1 | tool translate (→ layout_constraint) | `gestureToConstraints()` | `src/shared/gestures.ts` |
| 1 | tool execute (→ user_layout_1) | `optimizeLayout(script, constraints)` | `src/shared/optimizer.ts` |
| 1 | human select (region) | "Select region" rectangle tool | `StorylineView.tsx` |
| 1 | human specify (sketched_path) | "Sketch path" freehand tool | `StorylineView.tsx` |
| 1 | human modify (→ user_layout_2) | "Apply reshape" → `applySketch()` | `src/shared/sketch.ts` |
| 2 | human specify (agent_trigger) | "Suggest alternatives" button | `src/components/AgentPanel.tsx` |
| 2 | model select (layout_action) | `POST /api/agent/select-action` → `selectLayoutAction()` → `callModel()` | `server/agent.ts`, `server/llm.ts` |
| 2 | tool execute (candidate + collect) | `optimizeLayout(script, candidate.constraints + action)` and push to gallery | `src/App.tsx` `runAgent()` |
| 2 | loop | repeat model select / tool execute until action limit (15 default) | `src/App.tsx` `runAgent()` |
| 3 | human select (chosen_layout) | click a gallery card | `SuggestionGallery.tsx` |
| 3 | human specify (refinement) | same drag tools on the chosen layout | `StorylineView.tsx` |
| 3 | tool translate | `gestureToConstraints()` | `src/shared/gestures.ts` |
| 3 | tool execute (refined_layout) | `optimizeLayout()` | `src/shared/optimizer.ts` |
| 3 | human modify (final_storyline) | style tools: colours, stroke, relationships, icons, images, text; export | `src/components/StylePanel.tsx` |

## Images

None in the design.

## Open choices and defaults taken

- Model provider: local Claude Code CLI (`haiku` by default for the 15-call loop; `LLM_MODEL` env overrides).
- The design's model is an RL actor-critic; with no trained policy available, the same *select an action*
  role is played by an LLM that sees both layouts as compact ordering/position tables and metrics.
- Persistence: in-browser state only; project export/import as JSON; SVG/PNG export.
- Layout: three stage tabs (Shape · Suggestions · Refine & Style), canvas in the centre, tools on the left,
  constraint list / inspector on the right, suggestion gallery as a strip under the canvas.
- No steps are added beyond the design.
