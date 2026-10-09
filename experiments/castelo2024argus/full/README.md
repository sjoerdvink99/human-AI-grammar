# System X — AR task-assistant monitor & debugger

![Screenshot of the rebuilt app](screenshot.webp)

A visual analytics web app for developers of an AR task assistant. It has two modes:

- **Live monitoring** — a simulated AR headset streams camera, depth, gaze and pose data. Three model
  roles run on the stream: object detection (model_1), action recognition (model_2) and step/error
  tracking (model_3). The dashboard shows the stream and every model output, and the developer can
  record sessions.
- **Offline analysis** — brush histograms to find recorded sessions, then inspect one in linked
  temporal (video + model timelines, confidence threshold, panoramic mosaic) and spatial
  (3D point cloud, gaze, object positions, gaze heatmap) views.

Built from `design.json` (Human-AI grammar design). See `PLAN.md` and `NOTES.md`.

## Run

```bash
npm install
npm run build && npm start          # http://localhost:5174
# or, for development with hot reload:
npm run dev                         # http://localhost:5173 (API on 5174)
```

Requirements: Node 20+ and the Claude Code CLI (`claude`) on the PATH and logged in. Every model step calls
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment
(`server/src/model/provider.ts`). Environment variables:

| var | default | meaning |
| --- | --- | --- |
| `MODEL` | `haiku` | model passed to `claude --model` |
| `MODEL_PROVIDER` | `claude-cli` | `mock` = deterministic stub (tests only) |
| `MODEL_TIMEOUT_MS` | `90000` | per-call timeout |
| `PORT` | `5174` | server port |
| `DATA_DIR` | `data/sessions` | where recorded sessions are stored |

`npm run seed -- --seed 7 --error skip_coffee --every 3` records one complete simulated task run with the
real models (error kinds: `none`, `skip_filter`, `skip_coffee`, `order_stir`). One run takes about 5 minutes.

Checks: `npm run typecheck`, `npm test` (vitest, mock provider), `npm run build`.

## Design → code

| Process | Transformation | Implemented by |
| --- | --- | --- |
| 1 Live Model Monitoring | (input) `task_description_1`, `sensor_stream_1` | `server/src/sim/task.ts`, `HeadsetSimulator.tick` in `server/src/sim/simulator.ts` |
| | `[model_1 extract]` → `object_detections_1*` | `detectObjects` in `server/src/model/models.ts` (vision call on the frame PNG; 3D localisation via `localize` from depth) |
| | `[model_2 assign]` → `action_detections_1*` | `recognizeActions` in `server/src/model/models.ts` (3-frame clip) |
| | `[model_3 assign]` → `task_state_1` | `predictTaskState` in `server/src/model/models.ts` (HMM-like belief update with history) |
| | `[tool compose]` → `live_dashboard_1` | `LiveRuntime` broadcast in `server/src/live.ts` + `web/src/live/LiveDashboard.tsx` |
| 2 Record Live Session | `[human specify]` → `record_start_1` | “Start recording” in `web/src/live/RecordControls.tsx` |
| | `[tool execute]` → `recording_1` | `Recorder.start/appendSample/appendInference` in `server/src/recorder.ts` |
| | `[human specify]` → `record_stop_1` | “Stop recording” in `RecordControls.tsx` |
| | `[tool execute]` → `sessions_1*` | `Recorder.stop` → `saveSession` in `server/src/store.ts` |
| 3 Find and Load Recorded Session | `[human select]` → `session_filters_1` | d3 brushes in `Histogram` in `web/src/offline/SessionBrowser.tsx` |
| | `[tool select]` → `matching_sessions_1*` | `filterSessions` in `server/src/store.ts` (`GET /api/sessions`) |
| | `[human select]` → `session_1` | session table row click in `SessionBrowser.tsx`, loaded in `OfflineView.tsx` |
| 4 Temporal Model Debugging | `[tool translate]` → `video_1`, `model_timeline_1` | `VideoPlayer.tsx`, `Timeline.tsx` in `web/src/offline/temporal/` |
| | `[human select]` → `timestamp_1` | timeline click/drag, transport slider |
| | `[tool select]` → `frame_1`, `predictions_1` | `frameAt`, `predictionsAt` in `web/src/offline/sessionUtils.ts` |
| | `[human specify]` → `confidence_threshold_1` | threshold slider in `TemporalView.tsx` |
| | `[tool select]` → `visible_predictions_1` | `filterByConfidence` in `sessionUtils.ts` |
| | `[tool translate]` → `temporal_inspection_1` | `TemporalView.tsx` (overlays, timeline greying, predictions panel) |
| 5 Panoramic Video Inspection | `[human specify]` → `panorama_mode_1` | Raw / Panoramic toggle in `VideoPlayer.tsx` |
| | `[tool compose]` → `panoramic_mosaics_1*` | `composeMosaic` in `web/src/offline/temporal/panorama.ts` (cached per timestamp) |
| | `[tool translate]` → `panoramic_player_1` | panoramic canvas in `VideoPlayer.tsx` |
| 6 Spatial Behavior and Model Inspection | `[tool compose]` → `world_cloud_1`, `gaze_points_1*`, `object_positions_1*`, `gaze_heatmap_1` | `composeSpatial` in `web/src/offline/spatial/spatialCompose.ts` |
| | `[tool translate]` → `spatial_view_1` | three.js scene in `web/src/offline/spatial/SpatialView.tsx` |
| | `[human select]` → `gaze_point_1` | raycast click on gaze points in `SpatialView.tsx` |
| | `[tool match]` → `frame_2`, `frame_predictions_1` | `matchGazePoint` in `spatialCompose.ts`, shown under the 3D view |
