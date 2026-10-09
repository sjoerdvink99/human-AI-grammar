# System X — workspace layout assistant

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). A simulated 16:9 screen holds app
windows arranged in **zones**. The assistant recommends apps for a spoken or typed goal and
assigns them to zones; the user can also arrange windows manually and mark keep-clear areas.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # serves dist/ + API on :3001
npm test             # unit tests for the deterministic tool steps
```

Requires the Claude Code CLI (`claude`) on `PATH`. Model steps call
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the
environment (`server/model.ts`, function `callModel`). Set `CLAUDE_MODEL` (default `sonnet`)
to change the model. Speech input uses the browser's Web Speech API (Chrome/Edge/Safari).

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[tool_2 translate]` spoken_goal → goal | `client/src/components/GoalInput.tsx` (SpeechRecognition) |
| 2 | `[human select]` zone_templates → selected_recommendation_templates | `TemplateGallery.tsx`, `App.tsx` `chooseRecTemplates` |
| 2 | `[human specify]` → recommendation_zones | `shared/optimizer.ts` `templatesToZones` + zone drag/resize/remove in `Screen.tsx` |
| 2 | `[model select]` → recommended_apps + relevance_scores | `server/pipeline.ts` `recommendApps` (`POST /api/recommend-apps`) |
| 2 | `[tool_3 evaluate]` → cost_matrix | `shared/optimizer.ts` `computeCostMatrix` |
| 2 | `[tool_3 compose]` → assignment_prompt | `shared/optimizer.ts` `composeAssignmentPrompt` |
| 2 | `[model assign]` → app_assignments | `server/pipeline.ts` `assignApps` (`POST /api/assign`) |
| 2 | `[tool_3 execute]` → optimized_zones | `shared/optimizer.ts` `executeAssignments` |
| 2 | `[tool_1 translate]` → suggested_workspace | `shared/windowManager.ts` `zonesToWorkspace` |
| 2/3 | `[human select]` → app_decisions | Keep/Drop buttons in `Screen.tsx` and `AssistantPanel.tsx` `DecisionList` |
| 2/3 | `[tool_1 modify]` → confirmed_workspace | `shared/windowManager.ts` `applyDecisions`, `App.tsx` `confirm` |
| 3 | `[human modify]` suggested_workspace_1 → _2 | drag/resize suggested windows in `Screen.tsx`; "Reset to suggestion" restores _1 |
| 4 | `[human select]` → selected_arrangement_templates | `TemplateGallery.tsx` in "Arrange windows" mode |
| 4 | `[human specify]` → arrangement_zones | `templatesToZones` + "Edit zones" toggle |
| 4 | `[human specify]` → spatial_edit | drag a window's title bar and drop it (`Screen.tsx` `onWindowDrop`) |
| 4 | `[tool_1 modify]` (loop) | `shared/windowManager.ts` `snapWindowToZone`, once per drop |
| 5 | `[human specify]` → occlusion_zones | draw rectangles in "Keep-clear zones" mode |
| 5 | `[tool_1 evaluate]` → overlap_warning | `shared/windowManager.ts` `detectOverlaps` (live, red pulsing overlay + banner) |
| 5 | `[tool_1 modify]` → arrangement_zones_2 + windows_2 | `shared/windowManager.ts` `avoidOcclusions` ("Resolve overlaps", with Undo) |

interaction_logs are stored in `server/data/logs.json` (seeded with a sample history on first
run) and appended whenever windows are opened, focused, moved, closed, kept or dropped.
