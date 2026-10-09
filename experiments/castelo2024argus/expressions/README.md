# System X — perception monitor

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from `design.json` (Human-AI grammar design, six processes).
A simulated head-worn sensor streams egocentric video, head pose, eye gaze and depth.
Three model roles analyse the stream live (objects → actions → task state); the
results appear on a live dashboard, can be recorded into sessions, and recorded
sessions can be filtered and explored in temporal, panoramic and 3D spatial views.

## Run

```bash
npm install
npm run dev        # server on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
npm test           # vitest (tool steps + perception wiring with a mock provider)
npm run typecheck
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) logged in. Every model
step calls `claude -p --output-format json --json-schema … --tools Read` with the
`CLAUDECODE` variable removed (see `server/model.ts#callModel`). Environment:

| Variable | Default | Meaning |
| --- | --- | --- |
| `MODEL` | `haiku` | model for all three roles |
| `MODEL_1`, `MODEL_2`, `MODEL_3` | — | per-role override (object, action, task-state model) |
| `MODEL_PROVIDER` | `claude-cli` | `mock` returns fixed outputs (tests only) |
| `PORT` / `DATA_DIR` | `3001` / `./data` | server port and storage |

### Walkthrough
1. **Live**: the sensor stream starts automatically. Tick *Perception models* to run the three
   models continuously; edit the task description on the right if you like.
2. Click **● Record**, wait, then **■ Stop** — the session is saved and a link opens it.
3. **Sessions**: filter by text, date, duration, detected objects/actions and errors; click a row.
4. **Temporal** tab: play/scrub the video or click the model timeline; the inspection panel
   shows that frame with predictions, filtered by the confidence slider.
5. **Panorama** tab: choose a mode (per task step / every 15 s / whole session); the mosaic
   follows the shared playhead.
6. **Spatial** tab: orbit the point cloud, gaze points, object positions and gaze heatmap; click a
   gaze point to see the matched frame and its predictions.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model_1 extract]` task_description + sensor_stream → object_detections* | `server/perception.ts#extractObjects` |
| 1 | `[model_2 assign]` … → action_detections* | `server/perception.ts#assignActions` |
| 1 | `[model_3 assign]` … → task_state | `server/perception.ts#assignTaskState` |
| 1 | `[tool compose]` → live_dashboard | `server/index.ts#composeDashboard` + `src/views/LiveDashboard.tsx` |
| 2 | `[human specify]` record_start | Record button, `LiveDashboard.tsx` |
| 2 | `[tool execute]` → recording | `server/recorder.ts#Recorder.start` |
| 2 | `[human specify]` record_stop | Stop button, `LiveDashboard.tsx` |
| 2 | `[tool execute]` → sessions* | `server/recorder.ts#Recorder.stop` → `SessionStore.save` |
| 3 | `[human select]` session_filters | filter form, `src/views/SessionBrowser.tsx` |
| 3 | `[tool select]` → matching_sessions* | `server/sessions.ts#filterSessions` |
| 3 | `[human select]` → session | row click, `SessionBrowser.tsx` |
| 4 | `[tool translate]` → video + model_timeline | `server/temporal.ts#videoManifest`, `#buildTimeline`; `src/components/VideoPlayer.tsx`, `ModelTimeline.tsx` |
| 4 | `[human select]` timestamp | timeline click/drag or video scrub |
| 4 | `[tool select]` → frame + predictions | `server/temporal.ts#selectAtTimestamp` (`GET /api/sessions/:id/at`) |
| 4 | `[human specify]` confidence_threshold | slider, `src/views/TemporalView.tsx` |
| 4 | `[tool select]` → visible_predictions | `shared/tools.ts#filterPredictions` |
| 4 | `[tool translate]` → temporal_inspection | inspection panel, `TemporalView.tsx` |
| 5 | `[human specify]` panorama_mode | mode buttons, `src/views/PanoramaView.tsx` |
| 5 | `[tool compose]` → panoramic_mosaics* | `server/panorama.ts#composePanoramas` |
| 5 | `[tool translate]` → panoramic_player | player in `PanoramaView.tsx` |
| 6 | `[tool compose]` → world_cloud + gaze_points* + object_positions* + gaze_heatmap | `server/spatial.ts#composeSpatial` |
| 6 | `[tool translate]` → spatial_view | three.js scene, `src/views/SpatialView.tsx` |
| 6 | `[human select]` gaze_point | click in 3D view |
| 6 | `[tool match]` → frame + frame_predictions | `server/spatial.ts#matchGazePoint` |

Representations are typed in `shared/types.ts` under their design names. The sensor
simulator is `server/simulator.ts`. See `PLAN.md` for the plan and `NOTES.md` for every
decision the design left open.
