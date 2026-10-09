# PLAN — System X (zone-based workspace / window layout assistant)

The design has no goal, description, representation descriptions, references or images.
From the identifiers I infer: a **workspace window manager** where screen space is split into
**zones** (from templates), windows of **apps** are placed into zones, a model recommends
and assigns apps to zones for a (spoken or typed) **goal**, and the user can also arrange
windows manually and declare **occlusion zones** that windows must keep clear.
It is built as a web app that simulates a desktop: a canvas ("screen") with app windows.

## Stack (repo was empty — recommended default taken)

- `server/` Node 20 + Express, TypeScript run with `tsx`. JSON file persistence in `server/data/`.
- `client/` Vite 5 + React 18 + TypeScript. No UI library; plain CSS.
- Model provider: one function `callModel()` in `server/model.ts` that shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Speech: browser Web Speech API (`SpeechRecognition`) as `tool_2`, with a typed fallback.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| spoken_goal | audio (live mic stream via SpeechRecognition) | user's spoken goal | `client/src/components/GoalInput.tsx` |
| goal | string | what the user wants to do now, e.g. "write the quarterly report" | `client/src/state.ts` |
| zone_templates | `ZoneTemplate[]` | named layouts, each a list of normalized rects (x,y,w,h in 0..1) | `shared/templates.ts` |
| interaction_logs | `InteractionLog[]` | {timestamp, app, action: open/focus/close/move, goal?, durationSec?} | `server/data/logs.json`, `server/logs.ts` |
| layout_constraints | `LayoutConstraints` record | maxApps, minZoneWidth/Height, pinnedApps, excludedApps, gap | `client/src/components/ConstraintsEditor.tsx` |
| selected_recommendation_templates | `string[]` template ids | templates chosen for recommendation | state.ts |
| recommendation_zones | `Zone[]` | concrete zones (pixel-normalized rects w/ id) from selected templates, user-editable | state.ts |
| recommended_apps | `string[]` app ids (fixed catalog) | apps the model picks for the goal | state.ts |
| relevance_scores | `number[]` 0..1 aligned with recommended_apps | model-provided relevance | state.ts |
| cost_matrix | `number[][]` apps × zones | deterministic placement cost | `shared/optimizer.ts` |
| assignment_prompt | string | prompt composed from zones, scores, cost matrix | `shared/optimizer.ts` (composeAssignmentPrompt) |
| app_assignments | `{appId, zoneId, rationale}[]` | model's app→zone assignment | state.ts |
| optimized_zones | `Zone[]` with appId | assignments validated/repaired + geometry optimized | `shared/optimizer.ts` |
| suggested_workspace | `Workspace` (windows with rect, app, status "suggested") | preview of layout | state.ts |
| app_decisions | `Record<appId,'accept'|'reject'>` | per-app accept/reject | state.ts |
| confirmed_workspace | `Workspace` | live windows after applying decisions | state.ts |
| windows | `WindowRect[]` | live app windows on the screen | state.ts |
| selected_arrangement_templates | `string[]` | templates chosen for manual arrangement | state.ts |
| arrangement_zones | `Zone[]` | snap zones for manual arrangement | state.ts |
| spatial_edit | `{windowId, zoneId}` or drag rect | user drag of a window onto a zone | Screen.tsx |
| occlusion_zones | `Zone[]` | regions to keep clear (drawn by user) | state.ts |
| overlap_warning | visual | red hatched overlay + banner on overlapping zones/windows | Screen.tsx |

## Transformations

| process | actor op | function / component | file |
| --- | --- | --- | --- |
| P1 | tool_2 translate | `useSpeech()` → goal text | GoalInput.tsx |
| P2 | human select | template gallery multi-select | TemplateGallery.tsx |
| P2 | human specify | `templatesToZones()` + zone editing on screen (drag/resize) | Screen.tsx |
| P2 | model select | `POST /api/recommend-apps` → `recommendApps()` | server/pipeline.ts |
| P2 | tool_3 evaluate | `computeCostMatrix()` | shared/optimizer.ts |
| P2 | tool_3 compose | `composeAssignmentPrompt()` | shared/optimizer.ts |
| P2 | model assign | `POST /api/assign` → `assignApps()` | server/pipeline.ts |
| P2 | tool_3 execute | `executeAssignments()` | shared/optimizer.ts |
| P2 | tool_1 translate | `zonesToWorkspace()` | shared/windowManager.ts |
| P2/P3 | human select | accept/reject chips on suggested windows | SuggestionPanel.tsx |
| P2/P3 | tool_1 modify | `applyDecisions()` | shared/windowManager.ts |
| P3 | human modify | drag/resize suggested windows before confirming | Screen.tsx |
| P4 | human select | template gallery (arrangement mode) | TemplateGallery.tsx |
| P4 | human specify | `templatesToZones()` + zone edit | Screen.tsx |
| P4 | human specify | drag window over zones (spatial_edit) | Screen.tsx |
| P4 | tool_1 modify | `snapWindowToZone()` — loop: repeat per drag | shared/windowManager.ts |
| P5 | human specify | draw occlusion rectangles | Screen.tsx |
| P5 | tool_1 evaluate | `detectOverlaps()` | shared/windowManager.ts |
| P5 | tool_1 modify | `avoidOcclusions()` → arrangement_zones_2, windows_2 | shared/windowManager.ts |

## Process connections / triggers (inferred, no descriptions)
- P1 → P2: transcript fills the goal field; user may edit it.
- P2 → P3: suggested workspace can be dragged/resized before accept/reject (P3 is the "edit before confirm" branch).
- Confirmed workspace becomes the live `windows`, which P4/P5 operate on.
- P4 loop: every drag-drop of a window onto a zone is one round; it stops when the user leaves arrangement mode.
- P5: triggered when the user adds/changes an occlusion zone; warning is shown immediately, "Resolve" applies the modification.

## Open choices (defaults taken)
See NOTES.md after implementation.
