# PLAN — System X (XR window manager with zones + LLM recommendations)

Design: `design.json` (5 processes, no references, no images).

## Stack (repository was empty → minimal stack, default taken without waiting)

- **Backend**: Node ≥ 20, zero npm dependencies (`node:http`). `server.mjs` serves static files and JSON endpoints.
- **Model provider**: `src/model.mjs → callModel({prompt, schema})` spawns `claude -p --output-format json --json-schema … --tools ""`, with `CLAUDECODE` removed from the environment. This is the only place that knows the provider.
- **tool_3** (cost + prompt composition + constrained optimizer): `src/tool3.mjs`, deterministic, unit-tested with `node --test`.
- **Frontend**: vanilla ES modules, no build step. The "XR space" is a front view of a virtual room (3 m × 1.6 m wall, 1 unit = 1 cm) drawn with CSS 3D perspective. Each zone and window gets a yaw that turns it toward the user (that's the "reorient").
- **tool_1** (XR interface / spatial interaction engine): `public/js/tool1_spatial.js` (snapping, resizing, moving groups, overlap checks, push-aside, translating assignments into windows).
- **tool_2** (speech-to-text): the browser's Web Speech API (`public/js/tool2_speech.js`), with a text field as the alternative.
- **Persistence**: `localStorage` (workspace, logs, constraints). Server is stateless.

## Representations

| id | type | contents | file |
|---|---|---|---|
| spoken_goal | audio (live mic stream via SpeechRecognition) | goal said aloud | public/js/tool2_speech.js |
| goal | string | work goal text | public/js/state.js (`state.goal`) |
| zone_templates | `ZoneTemplate[]` {id,name,cells:[{id,rx,ry,rw,rh}]} | predefined zone layouts | public/js/catalog.js |
| interaction_logs | `InteractionLog[]` {app, launches, minutes, lastCell:'center'\|'periphery', context} | past app usage, seeded + appended on use | public/js/state.js |
| layout_constraints | record {minCellW,minCellH,maxZoneW,maxZoneH,reachRadius,gap} | form | public/js/state.js |
| selected_recommendation_templates | `string[]` template ids | template picks for rec zones | state.selectedRecTemplates |
| recommendation_zones | `Zone[]` kind='recommendation' | placed rec zones | state.zones |
| recommended_apps | `string[]` (from fixed APP_CATALOG) | model pick | state.pipeline.recommendedApps |
| relevance_scores | `number[]` 0..1 parallel to apps | model scores, shown as bars | state.pipeline.relevance |
| cost_matrix | table apps × cells | tool_3 costs, shown as heat table | state.pipeline.costMatrix |
| assignment_prompt | string | composed by tool_3, shown read-only | state.pipeline.assignmentPrompt |
| app_assignments | record {cellKey: app} | model output (validated/repaired) | state.pipeline.assignments |
| optimized_zones | `Zone[]` | tool_3 optimized cell ratios / sizes / positions | state.pipeline.optimizedZones |
| suggested_workspace | {zones, windows} ghost layout; versions 1 and 2 kept | proposal | state.pipeline.suggested[] |
| app_decisions | {app: 'keep'\|'remove'\|{swap:app}} | review controls | state.pipeline.decisions |
| confirmed_workspace | {zones, windows} committed to the live space | | state.zones/windows |
| windows | `Win[]` {id,app,x,y,w,h,yaw,zoneId,cellId} | open app windows | state.windows |
| selected_arrangement_templates | `string[]` | template picks for manual zones | state.selectedArrTemplates |
| arrangement_zones | `Zone[]` kind='arrangement' | snap zones | state.zones |
| spatial_edit | {target, kind:'move'\|'resize', dx,dy} | live pointer drag | public/js/tool1_spatial.js |
| occlusion_zones | `Rect[]` | see-through clear areas | state.occlusion |
| overlap_warning | visual (red outline + banner) | intersection warning | view.js |

## Transformations

| process | actor op | function / component | file |
|---|---|---|---|
| 1 | tool_2 translate | `startDictation()` | public/js/tool2_speech.js |
| 2 | human select | template chips (AI panel) | public/js/app.js `renderTemplatePicker` |
| 2 | human specify | click-to-place rec zone in space | app.js `placeZoneAt` |
| 2 | model select ~ | `POST /api/recommend-apps` → `recommendApps()` | src/pipeline.mjs |
| 2 | tool_3 evaluate | `computeCostMatrix()` | src/tool3.mjs |
| 2 | tool_3 compose | `composeAssignmentPrompt()` | src/tool3.mjs |
| 2 | model assign ~ | `POST /api/assign` → `assignApps()` | src/pipeline.mjs |
| 2 | tool_3 execute | `optimizeZones()` | src/tool3.mjs |
| 2 | tool_1 translate | `translateToWorkspace()` | public/js/tool1_spatial.js |
| 2/3 | human select | keep/swap/remove controls in Review panel | app.js `renderReview` |
| 2/3 | tool_1 modify | `commitWorkspace()` | tool1_spatial.js |
| 3 | human modify | "Edit proposal" mode: drag ghost windows / zone handles / change app | app.js |
| 4 | human select | template chips (Manual panel) | app.js |
| 4 | human specify | click-to-place arrangement zone | app.js |
| 4 | human specify (spatial_edit) | pointer drag of window / zone handle | app.js `onPointer*` |
| 4 | tool_1 modify | `snapWindow()`, `moveZone()`, `resizeZone()` | tool1_spatial.js |
| 5 | human specify | draw clear area | app.js |
| 5 | tool_1 evaluate | `findOcclusionOverlaps()` during drag | tool1_spatial.js |
| 5 | tool_1 modify | `pushAside()` on drop | tool1_spatial.js |

## Images
None in the design.

## Open choices (default taken)
- Provider: Claude Code CLI (required by the experiment), behind `callModel`.
- Persistence: localStorage.
- Layout: left control panel (mode tabs Manual / AI setup), centre XR space, right inspector for the AI pipeline trace and review.
- Validation: recommended apps restricted to a fixed catalog in code; relevance clamped to [0,1]; assignments repaired (invalid cells/apps dropped, duplicates removed, empty cells filled greedily by lowest cost).
