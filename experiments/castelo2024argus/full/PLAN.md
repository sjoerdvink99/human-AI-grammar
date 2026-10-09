# PLAN — System X (AR task-assistant monitoring & debugging)

There is no real AR headset, so a deterministic **headset simulator** (server side) plays the role of the
AR device. It produces the `sensor_stream` (camera frame, depth samples, gaze ray, head pose) for a
performer carrying out a physical task. Everything downstream follows the design.

## Stack (repository was empty)

- Backend: Node 20 + TypeScript (run with `tsx`), Express (REST), `ws` (live stream), `@resvg/resvg-js`
  (rasterises simulated camera frames to PNG so the vision model can look at a real image).
- Frontend: Vite + React + TypeScript, `d3` (histograms + brushing, timelines), `three` (3D spatial view).
- Model provider: the local Claude Code CLI (`claude -p --output-format json --json-schema …`, spawned with
  `CLAUDECODE` removed) behind a single function `callModel()` in `server/src/model/provider.ts`.
  `MODEL_PROVIDER=mock` swaps in a deterministic stub for offline tests only.
- Persistence: sessions on disk in `data/sessions/<id>/` (`session.json` + `frames/*.png`).

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| task_description | `TaskDescription` (instruction language) | task title + ordered step texts + object vocabulary | `server/src/sim/task.ts` |
| sensor_stream | `SensorSample` (multimodal) | camera PNG, depth grid, gaze origin/dir/hit, head pose, timestamp | `server/src/sim/simulator.ts` |
| object_detections* | `ObjectDetection[]` (label record) | label, bbox (normalised), confidence, 3D position (from depth) | `shared/types.ts` |
| action_detections* | `ActionDetection[]` (label record) | verb/action text, confidence | `shared/types.ts` |
| task_state | `TaskState` (label record) | current step index, step confidences, error flag + message, reasoning | `shared/types.ts` |
| live_dashboard | React view | camera + overlays, sensor panels, model outputs, reasoning | `web/src/live/LiveDashboard.tsx` |
| record_start / record_stop | categorical command | `"start"` / `"stop"` button press | `web/src/live/RecordControls.tsx` |
| recording | `Recording` record | frames + model outputs captured in memory | `server/src/recorder.ts` |
| sessions* | `SessionMeta[]` | stored sessions + metadata (duration, #frames, mean conf, #errors…) | `server/src/store.ts` |
| session_filters | `Record<field,[lo,hi]>` (selection) | brushed ranges on histograms | `web/src/offline/SessionBrowser.tsx` |
| matching_sessions* | `SessionMeta[]` | sessions passing filters (server `GET /api/sessions?…`) | `server/src/store.ts` |
| session | `Session` | full loaded session | `web/src/offline/OfflineView.tsx` |
| video / model_timeline | views | frame player; timelines of objects/actions/steps + confidence + coverage | `web/src/offline/temporal/*` |
| timestamp | number (selection) | selected ms | state in `OfflineView` |
| frame / predictions | PNG + record | nearest frame + nearest model outputs | `web/src/offline/sessionUtils.ts` |
| confidence_threshold | number (instruction) | slider 0..1 | `TemporalView` |
| visible_predictions | record | detections with conf ≥ threshold | `sessionUtils.ts` |
| temporal_inspection | view | linked video + timelines at the timestamp | `TemporalView.tsx` |
| panorama_mode | categorical | toggle raw / panoramic | `VideoPlayer.tsx` |
| panoramic_mosaics* | canvases | per-timestamp mosaic of frames in ±2 s, placed by head yaw/pitch | `web/src/offline/temporal/panorama.ts` |
| panoramic_player | view | player showing mosaics with detection overlays | `VideoPlayer.tsx` |
| world_cloud, gaze_points*, object_positions*, gaze_heatmap | spatial arrays | from depth+pose / gaze / detections / density | `web/src/offline/spatial/spatialCompose.ts` |
| spatial_view | three.js view | point cloud, gaze path, object markers, heatmap | `SpatialView.tsx` |
| gaze_point / frame_2 / frame_predictions | selection / PNG / record | clicked gaze sample → matched frame + outputs | `SpatialView.tsx` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | [model_1 extract] | `detectObjects(task, sample)` — vision call with frame PNG | `server/src/model/models.ts` |
| 1 | [model_2 assign] | `recognizeActions(task, samples, objects)` — short clip (3 frames) + objects | same |
| 1 | [model_3 assign] | `predictTaskState(task, objects, actions, history)` — step + error | same |
| 1 | [tool compose] | WebSocket broadcast + `LiveDashboard` | `server/src/live.ts`, `web/src/live/*` |
| 2 | [human specify] start | Record button | `RecordControls.tsx` |
| 2 | [tool execute] | `Recorder.start/append` | `server/src/recorder.ts` |
| 2 | [human specify] stop | Stop button | `RecordControls.tsx` |
| 2 | [tool execute] | `Recorder.stop` → `store.saveSession` | `recorder.ts`, `store.ts` |
| 3 | [human select] | brush histograms | `SessionBrowser.tsx` |
| 3 | [tool select] | `filterSessions(filters)` | `server/src/store.ts` |
| 3 | [human select] | click a session row | `SessionBrowser.tsx` |
| 4 | [tool translate] | build video + timelines | `TemporalView.tsx`, `Timeline.tsx` |
| 4 | [human select] | click/scrub timeline or video slider | `Timeline.tsx` |
| 4 | [tool select] | `frameAt`, `predictionsAt` | `sessionUtils.ts` |
| 4 | [human specify] | confidence slider | `TemporalView.tsx` |
| 4 | [tool select] | `filterByConfidence` | `sessionUtils.ts` |
| 4 | [tool translate] | re-render linked video + timeline | `TemporalView.tsx` |
| 5 | [human specify] | Raw/Panoramic toggle | `VideoPlayer.tsx` |
| 5 | [tool compose] | `composeMosaic` | `panorama.ts` |
| 5 | [tool translate] | player renders mosaics + overlays | `VideoPlayer.tsx` |
| 6 | [tool compose] | `composeSpatial(session)` | `spatialCompose.ts` |
| 6 | [tool translate] | three.js scene | `SpatialView.tsx` |
| 6 | [human select] | click a gaze point | `SpatialView.tsx` |
| 6 | [tool match] | nearest timestamp → frame + predictions | `spatialCompose.ts` |

## Open choices (defaults taken)

- Provider: Claude Code CLI, Haiku by default (`MODEL=haiku`, override via env) for latency.
- Live loop: simulator 5 fps; model pipeline runs back-to-back on the latest sample (async, so model
  latency is visible as a developer would see it).
- Layout: top bar with Live / Offline modes; offline = session browser (left), temporal view (centre),
  spatial view (right).
- No extra steps added beyond the design. The simulator is an input source, not a transformation.
