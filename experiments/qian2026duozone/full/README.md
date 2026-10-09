# System X — XR window manager

![Screenshot of the rebuilt app](screenshot.webp)

A browser prototype of an XR window manager with **Arrangement Zones** (manual snapping, resizing,
and grouping), **Recommendation Zones** (LLM-guided app and layout recommendations that you accept or
adjust), **optional voice input** for the work goal, and **occlusion-free areas**. The XR space is
simulated as a wall in front of the user (320 × 170 cm) drawn with CSS 3D perspective.

Built from `design.json` (Human-AI grammar design). See `PLAN.md` for the plan and `NOTES.md` for every
decision the design left open.

## Run

```bash
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # node --test: tool_1 and tool_3 unit tests
npm run check        # syntax check of every module
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) logged in. No npm dependencies.
Model calls run `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed
from the environment. The provider sits behind `callModel()` in `src/model.mjs`. Optional env vars:
`CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

Voice input uses the browser's Web Speech API (Chrome, Edge, Safari). Where it isn't available, type the goal.

## How to use

- **Manual arrangement** tab (processes 4 and 5): select templates, click "＋ template", then click in
  the space to place a zone. Drag a window's title bar onto a cell to snap it. Drag a zone's bar to move
  it with its windows, or its corner handle to resize them all. Use "Draw clear area" to add an
  occlusion-free area.
- **AI workspace** tab (processes 1–3): type or speak a goal, pick templates and place Recommendation
  Zones, then press *Recommend workspace*. The right panel shows each pipeline step. Review the proposal
  with Keep / Swap / Remove, optionally *Edit layout* (this creates v2, which you can compare with or
  revert to v1), then *Confirm* or *Reject*.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 Transcribe a spoken goal | `[tool_2 translate]` spoken_goal → goal | `public/js/tool2_speech.js` `startDictation()`, wired to the 🎤 button in `public/js/app.js` |
| 2 AI-recommended workspace | `[human select]` selected_recommendation_templates | `app.js` `renderTemplatePicker(…, 'selectedRecTemplates')` |
| | `[human specify]` recommendation_zones | `app.js` space `pointerdown` with the `placeZone` tool → `tool1_spatial.js` `zoneFromTemplate()` |
| | `[model select]~` recommended_apps + relevance_scores | `src/pipeline.mjs` `recommendApps()` → `POST /api/recommend-apps` |
| | `[tool_3 evaluate]` cost_matrix | `src/tool3.mjs` `computeCostMatrix()` → `POST /api/cost-matrix` |
| | `[tool_3 compose]` assignment_prompt | `src/tool3.mjs` `composeAssignmentPrompt()` → `POST /api/compose-prompt` |
| | `[model assign]~` app_assignments | `src/pipeline.mjs` `assignApps()` (+ `repairAssignments()`) → `POST /api/assign` |
| | `[tool_3 execute]` optimized_zones | `src/tool3.mjs` `optimizeZones()` → `POST /api/optimize` |
| | `[tool_1 translate]` suggested_workspace | `public/js/tool1_spatial.js` `translateToWorkspace()` |
| | `[human select]` app_decisions | `app.js` `renderReview()` Keep / Swap / Remove |
| | `[tool_1 modify]` confirmed_workspace | `tool1_spatial.js` `commitWorkspace()` (Confirm button) |
| 3 Refine a suggested workspace | `[human modify]` suggested_workspace_1 → _2 | `app.js` "Edit layout": `proposalScene(true)`, dragging windows and zones, app `<select>` in ghost windows |
| | `[human select]` app_decisions_2 | the same review controls, on v2 |
| | `[tool_1 modify]` confirmed_workspace_2 | `commitWorkspace()` with `suggested[1]` |
| 4 Arrange windows manually | `[human select]` selected_arrangement_templates | `app.js` `renderTemplatePicker(…, 'selectedArrTemplates')` |
| | `[human specify]` arrangement_zones | `placeZone` tool → `zoneFromTemplate()` |
| | `[human specify]` spatial_edit | space `pointerdown` / `pointermove` (drag state `drag`) |
| | `[tool_1 modify]` (loop) | `snapWindow()`, `moveZone()`, `resizeZone()`, `syncZoneWindows()`, `moveWindow()` |
| 5 Occlusion-free area | `[human specify]` occlusion_zones | "Draw clear area" tool (`occ-draw` drag) |
| | `[tool_1 evaluate]` overlap_warning | `findOcclusionOverlaps()` during drag → red outline and banner |
| | `[tool_1 modify]` arrangement_zones_2 / windows_2 | `pushAside()` / `clearOcclusions()` on drop |

Shared data (app catalog, zone templates, default constraints, geometry) is in `public/js/catalog.js`.
State and persistence (localStorage) are in `public/js/state.js`.
