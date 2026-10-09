# System X — in-situ AR authoring over a reconstructed scene graph

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 16 processes). A person scans a place, the system
reconstructs a labelled point cloud and a **scene graph**, then the person brainstorms and
places / edits / removes virtual 3D content by voice or by direct manipulation in an AR view.

No AR hardware is available in a desktop browser, so the physical place is a synthetic plaza
rendered with three.js and the device sensors (under-exposed noisy camera, short-range LiDAR
with holes, tracking with an unknown origin) are simulated. Everything downstream of the
sensors is computed from those sensor outputs only.

## Run

```bash
npm install
npm run dev        # server :8787 + Vite :5173 → open http://localhost:5173
npm run build      # typecheck + production bundle (then: npm start → http://localhost:8787)
npm test           # unit tests for the deterministic tool steps
```

Requirements: Node 20+, the `claude` CLI logged in. Every model step except speech recognition
calls `claude -p --output-format json --json-schema …` (with `CLAUDECODE` removed from the
environment) through one function, `callModel()` in `server/model/provider.ts`.
Optional env: `SYSTEMX_MODEL` (CLI `--model`), `SYSTEMX_MAX_PARALLEL` (default 4).
Speech input uses the browser Web Speech API (Chrome/Edge/Safari); every voice field also
accepts typed text.

Usage: **1 · Scan** → "Capture 8 frames" → "Reconstruct scene graph" (≈2 min). **2 · Author in AR**
→ click the view, walk with WASD/arrows, drag to look. Commands in the bottom bar; tick
**Let me choose** for the variants with human selection.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_1 modify]` rgb_frames_1 → rgb_frames_2 | `server/pipeline/models.ts#model1Modify` |
| 1 | `[model_2 extract]` → inferred_depth_1 | `models.ts#model2Extract` |
| 1 | `[tool_1 compose]` → point_cloud_1 + depth_maps_2 | `server/pipeline/tools.ts#tool1Compose` |
| 1 | `[model_3 extract]` → masks_1 | `models.ts#model3Extract` |
| 1 | `[tool_2 select]` → masks_2 | `tools.ts#tool2Select` |
| 1 | `[tool_3 extract]` → object_crops_1 + context_crops_1 | `tools.ts#tool3Extract` |
| 1 | `[model_4 assign]` → semantic_labels_1 | `models.ts#model4Assign` |
| 1 | `[tool_4 compose]` → point_cloud_2 | `tools.ts#tool4Compose` |
| 1 | `[tool_5 cluster]` → masks_3 | `tools.ts#tool5Cluster` |
| 1 | `[tool_6 extract]` → scene_graph_1 | `tools.ts#tool6Extract`; orchestration `server/pipeline/process1.ts`; UI `web/src/components/ScanView.tsx` |
| 2 | `[tool_7 match]` camera_frames_1 → user_pose_1 | `web/src/tool7_localize.ts`, called in `AuthorView.tsx#localize` |
| 3 | `[human specify]` → manual_ideas_1 | `web/src/components/IdeasPanel.tsx` ("My ideas") |
| 4, 5, 8–14 | `[model_5 translate]` audio → request | `web/src/model5_transcribe.ts` + `components/VoiceInput.tsx` |
| 4 | `[model_6 generate]~` → brainstorm_idea_1 | `server/model/authoring.ts#model6Generate` (mode `idea`) |
| 5 | `[model_6 generate]~` → brainstorm_suggestions_1; `[human specify]` loops | same, mode `suggestions`; rounds kept in IdeasPanel history |
| 6 | `[human select]` → selected_idea_1 | click a suggestion in IdeasPanel (pinned) |
| 7 | `[tool_8 execute]` → preset_models_1 | `server/assets/tool8_library.ts#tool8Execute`; Library tab |
| 7 | `[human select]`, `[human specify]` manual_placement_1 | Library tile + click on surface + rotation/scale sliders |
| 7–16 | `[tool_9 execute]` → scene_graph_n+1 + ar_scene | `server/scene/tool9.ts#tool9Execute`; render `web/src/arViewport.ts` |
| 8–14 | `[model_7 assign]` → action plan | `authoring.ts#model7Assign`; routing in `web/src/processes.ts#runCommand` |
| 8, 9 | `[tool_9 extract]` → asset_prompt | `tool9.ts#tool9Extract` |
| 8, 9 | `[model_8 expand]~` → boosted_prompt | `authoring.ts#model8Expand` |
| 8, 9 | `[model_9 generate]~` → reference_image(s) (SVG) | `authoring.ts#model9Generate` |
| 8, 9 | `[model_10 extract]` → foreground_image(s) | `authoring.ts#model10Extract` |
| 8, 9 | `[model_11 translate]` → generated_mesh(es) | `authoring.ts#model11Translate` |
| 9 | `[human select]` → chosen_mesh_1 | run card gallery (`AuthorView.tsx#RunCard`) |
| 8, 9, 10 | `[model_12 generate]~` → placement plan / options | `authoring.ts#model12Place` |
| 9, 10 | `[human select]` → chosen/retrieved placement | run card options + ghost previews in the AR view |
| 10 | `[tool_8 match]` → retrieved_mesh_1 | `tool8_library.ts#tool8Match` |
| 11, 12 | `[model_12 generate]~` → pose_update(_options) | `authoring.ts#model12PoseUpdate` |
| 12 | `[human select]` → selected_pose_update_1 | run card options + ghost previews |
| 13, 14 | `[model_12 select]` → removal_targets / removal_options | `authoring.ts#model12Select` |
| 14 | `[human select]` → selected_removal_1 | run card options + red highlight boxes |
| 15 | `[human select]` selected_object_1, `[human specify]` pose_settings_1 | click object in AR view → Inspector form |
| 16 | `[human select]` object_to_remove_1, `[human specify]` remove_instruction_1 | Inspector "Delete" / "Hide" |

Process functions `process8 … process14` in `web/src/processes.ts` walk these steps in design
order. Server endpoints (`server/index.ts`) are one per transformation.

State is persisted in `data/scan.json` (process 1 artefacts) and `data/session.json` (scene-graph
versions, generated meshes, ideas). "Reset" in the header clears both.
