# PLAN — System X

The design (`design.json`) has six processes, no goal, no descriptions, no
representation descriptions, no references and no images. Everything below that
is not literally in the expressions is an inferred default (taken without
waiting for confirmation, as instructed). Read as a whole, the design describes a
**perception-monitoring tool for a task assistant**: a live sensor stream
(egocentric video + gaze + depth/pose) is analysed by three perception models
(objects → actions → task state), shown on a live dashboard, recorded into
sessions, and recorded sessions are explored in temporal, panoramic and 3D
spatial views.

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Backend | Node 20 + TypeScript (run with `tsx`), Express, Server-Sent Events for the live stream |
| Frontend | React 18 + Vite + TypeScript, three.js for the 3D view, custom SVG for timeline |
| Images | `sharp` (SVG → PNG for simulated frames, PNG compositing for panoramas) |
| Validation | `zod` for every model output and every request body |
| Model provider | `server/model.ts#callModel` → `claude -p --output-format json --json-schema … --tools Read` with `CLAUDECODE` removed from env; frames passed as file paths the CLI reads. `MODEL_PROVIDER=mock` exists only for tests. |
| Persistence | Files under `./data/sessions/<id>/` (session.json, depth.json, frames/*.png, panoramas/) |
| Sensor source | A deterministic simulator of a head-worn sensor (no hardware available): renders a kitchen scene where a person makes tea, emits RGB frame, head pose, eye-gaze ray and depth points at 2 fps |
| Tests | vitest for the deterministic tool steps and output validation |

## Representations

| Identifier | Type | Contents (inferred) | File |
| --- | --- | --- | --- |
| task_description | instruction language | free text task with numbered steps (editable on dashboard, default "Make a cup of tea") | `src/views/LiveDashboard.tsx`, `server/perception.ts` |
| sensor_stream | artifact multimodal | `SensorFrame` {seq, t, png, pose, gaze, depthPoints} | `server/simulator.ts`, `shared/types.ts` |
| object_detections | label record * | `ObjectDetection` {label, confidence, bbox[x,y,w,h] normalized} | `shared/types.ts` |
| action_detections | label record * | `ActionDetection` {verb, noun, label, confidence} | `shared/types.ts` |
| task_state | label record | `TaskState` {currentStep, stepText, completedSteps[], status, error, confidence} | `shared/types.ts` |
| live_dashboard | artifact visual | live frame + overlays + objects/actions/state panels | `src/views/LiveDashboard.tsx` |
| record_start / record_stop | instruction categorical | Record / Stop buttons | `src/views/LiveDashboard.tsx` |
| recording | artifact record | in-progress `Recording` (frames, perception entries) | `server/recorder.ts` |
| sessions | artifact record * | `SessionSummary` list on disk | `server/recorder.ts` |
| session_filters | selection record | `SessionFilters` {text, from, to, minDuration, maxDuration, objects[], actions[], hasErrors} | `src/views/SessionBrowser.tsx` |
| matching_sessions | artifact record * | filtered summaries | `server/sessions.ts` |
| session | artifact record | full `Session` | `server/recorder.ts` |
| video | artifact visual | frame-sequence player | `src/components/VideoPlayer.tsx` |
| model_timeline | artifact visual | object/action/step tracks over time | `src/components/ModelTimeline.tsx`, `server/temporal.ts` |
| timestamp | selection numeric | playhead seconds | `src/views/SessionView.tsx` |
| frame / predictions | artifact visual / record | frame nearest t + perception entry in effect at t | `server/temporal.ts` |
| confidence_threshold | instruction numeric | slider 0–1 | `src/views/TemporalView.tsx` |
| visible_predictions | artifact record | predictions ≥ threshold | `server/temporal.ts#filterPredictions` |
| temporal_inspection | artifact visual | frame with boxes + prediction table | `src/views/TemporalView.tsx` |
| panorama_mode | instruction categorical | whole / per_step / window | `src/views/PanoramaView.tsx` |
| panoramic_mosaics | artifact visual * | stitched PNGs | `server/panorama.ts` |
| panoramic_player | artifact visual | mosaic synced to playhead with current-frame box | `src/views/PanoramaView.tsx` |
| world_cloud, gaze_points*, object_positions*, gaze_heatmap | artifact spatial | 3D points | `server/spatial.ts` |
| spatial_view | artifact visual | three.js scene | `src/views/SpatialView.tsx` |
| gaze_point | selection spatial | clicked gaze sample | `src/views/SpatialView.tsx` |
| frame_2 / frame_predictions | artifact visual / record | frame + predictions matched to gaze point | `server/spatial.ts#matchGazePoint` |

## Transformations

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | model_1 extract | `extractObjects` (frame + task → detections) | `server/perception.ts` |
| P1 | model_2 assign | `assignActions` (frames + task + objects → actions) | `server/perception.ts` |
| P1 | model_3 assign | `assignTaskState` (frame + task + objects + actions → state) | `server/perception.ts` |
| P1 | tool compose | `composeDashboard` SSE payload + `LiveDashboard` | `server/index.ts`, `src/views/LiveDashboard.tsx` |
| P2 | human specify | Record button | `LiveDashboard.tsx` |
| P2 | tool execute | `Recorder.start` | `server/recorder.ts` |
| P2 | human specify | Stop button | `LiveDashboard.tsx` |
| P2 | tool execute | `Recorder.stop` → persists session | `server/recorder.ts` |
| P3 | human select | filter form | `SessionBrowser.tsx` |
| P3 | tool select | `filterSessions` | `server/sessions.ts` |
| P3 | human select | click a session row | `SessionBrowser.tsx` |
| P4 | tool translate | `buildTimeline` + video manifest | `server/temporal.ts` |
| P4 | human select | click timeline / scrub video | `ModelTimeline.tsx`, `VideoPlayer.tsx` |
| P4 | tool select | `selectAtTimestamp` | `server/temporal.ts` |
| P4 | human specify | threshold slider | `TemporalView.tsx` |
| P4 | tool select | `filterPredictions` | `server/temporal.ts` |
| P4 | tool translate | `TemporalInspection` render | `TemporalView.tsx` |
| P5 | human specify | panorama mode buttons | `PanoramaView.tsx` |
| P5 | tool compose | `composePanoramas` | `server/panorama.ts` |
| P5 | tool translate | `PanoramicPlayer` | `PanoramaView.tsx` |
| P6 | tool compose | `composeSpatial` | `server/spatial.ts` |
| P6 | tool translate | three.js `SpatialView` | `SpatialView.tsx` |
| P6 | human select | click a gaze point | `SpatialView.tsx` |
| P6 | tool match | `matchGazePoint` | `server/spatial.ts` |

## Open choices (defaults taken)

- Layout: top nav with **Live** and **Sessions**; opening a session shows three tabs
  (Temporal, Panorama, Spatial) sharing one playhead (`video`/`session` are shared state).
- Perception cadence: continuous serial loop on the latest frame while "Perception" is on.
- Models: Claude Haiku via the CLI by default (`MODEL` env to override; `MODEL_1/2/3` per role).
- No images in the design → nothing to reconcile.
- No extra steps added to the design.
