# PLAN — System X (virtual camera direction in a 3D scene)

The design has 12 processes, no goal/description, no representation descriptions, no references and no images.
Every transformation is a `tool` (deterministic code) or a `human` interaction — **there is no model step**,
so no LLM call is needed. `tool_2 translate` (audio → language) is speech-to-text, implemented with the
browser's speech recognition (with a typed fallback). All other steps are plain TypeScript.

Stack (repository was empty): **Vite + TypeScript + three.js**, no backend, vitest for unit tests.
All processes are modes (tabs) of one single-page app sharing one simulated 3D scene (`scene_1`).

## Representations

| Identifier | Type | Contents (inferred — design has no descriptions) | File |
| --- | --- | --- | --- |
| scene | artifact spatial | 3D room: three people, table, ball, plant, lamp, 4 floor calibration markers; simulated motion, speech and events | `src/scene.ts` |
| camera (1..7) | artifact record | `CameraRecord {position, target, fov, roll}`; one shared virtual camera, every committed version kept in a history with the process that produced it | `src/state.ts`, `src/camera.ts` |
| manual_controls | instruction record | `{pan, tilt, roll, dolly, truck, pedestal, fov}` offsets from the anchored camera | `src/processes/p01_manual.ts` |
| gaze_target | selection spatial | 3D point (+ object id) under a dwelling pointer in the scene view | `p02_gaze.ts` |
| viewfinder_gesture | instruction spatial | rectangle dragged on the scene view (screen space) | `p03_viewfinder.ts` |
| gesture_targets | selection spatial | objects whose projection lies inside the rectangle + their bounds | `p03_viewfinder.ts` |
| utterance | instruction audio | live microphone audio (level meter shown) | `p04_voice.ts` |
| spoken_command | instruction language | transcript (editable) | `p04_voice.ts` |
| voice_target | selection record | `{targets[], shot, angle, side}` parsed from the command | `src/voice.ts` |
| camera_path | instruction spatial | waypoints clicked on the floor + height, look-at, duration | `p05_path.ts` |
| microphone_levels* | artifact numeric | one level per person (simulated, optionally real mic for one person), shown as bars | `src/scene.ts`, `p06_speaker.ts` |
| active_speaker | selection record | `{personId, since}` with threshold + hold time | `src/speaker.ts` |
| cameras* | artifact record | 4 fixed PTZ camera rigs `CameraRecord` (cameras_1) and re-aimed copies (cameras_2) | `src/multicam.ts` |
| object_events* | artifact record | `{objectId, type, weight, t}` emitted by the scene (bounce, wave, walk, speech) and by buttons | `src/scene.ts` |
| heat_values* | artifact numeric | decaying per-object sum of event weights, bars | `src/multicam.ts` |
| hot_object | selection record | object with maximal heat | `src/multicam.ts` |
| active_camera | selection record | chosen camera index (shared by heat director and rule-based producer) | `src/multicam.ts` |
| camera_choice | selection record | camera clicked by the producer | `p08_producer.ts` |
| producer_rules | instruction record | `{strategy, subject, minShot, maxShot, avoidJumpCuts}` form | `src/multicam.ts` |
| view / producer_view / replay_view / mixed_reality_view | artifact visual | rendered canvases | `src/render.ts` |
| recording | artifact visual | WebM takes recorded from the camera view (MediaRecorder) | `p10_record.ts` |
| playback | artifact visual | `<video>` playback of a take | `p10_record.ts` |
| object_traces | artifact spatial | per-object position polylines extracted from the scene's position log | `src/traces.ts` |
| webcam_view | artifact visual | webcam stream (fallback: synthetic photo of the scene from a hidden pose, or uploaded image) | `p12_mixed.ts` |
| calibration | instruction spatial | 4 image points clicked for floor markers A–D | `p12_mixed.ts` |
| aligned_camera | artifact record | pose recovered from a homography (`CameraRecord`) | `src/calibrate.ts` |

## Transformations

| # | Actor op | Implementation |
| --- | --- | --- |
| 1 | human specify → tool_1 modify → tool_1 translate | sliders/keys → `applyManualControls()` → `renderCamera()` |
| 2 | human select → tool_1 modify → translate | pointer dwell/click raycast → `lookAtPoint()` (smoothed) → render |
| 3 | human specify → tool_1 select → modify → translate | drag rect → `objectsInRect()` → `frameObjects()` → render |
| 4 | human specify → tool_2 translate → tool_1 extract → modify → translate | mic → SpeechRecognition → `parseVoiceCommand()` → `shotFor()` → render |
| 5 | human specify → tool_1 execute → translate | floor clicks → `samplePath()` animation → render |
| 6 | tool_1 select → modify → translate | `selectActiveSpeaker()` → `shotFor(speaker)` → render |
| 7 | tool_1 assign → select → modify → select → translate | `assignHeat()` → `hottest()` → `aimRigs()` → `chooseCamera()` → program view |
| 8 | human select → translate | click camera monitor → program view |
| 9 | tool_1 select → translate | `ruleBasedCut()` → program view |
| 10 | tool_1 execute ×2 | MediaRecorder on camera view → `<video>` playback |
| 11 | tool_1 extract → translate | `extractTraces()` → top-down replay canvas with scrubber |
| 12 | human specify → tool_1 modify → translate | 4 clicks → `poseFromHomography()` → webcam + scene overlay |

## Open choices (defaults taken)

- Provider: none needed (no model steps). Speech-to-text: Web Speech API + typed fallback.
- Persistence: in-memory only; recordings downloadable.
- Layout: tabs per process along the top, scene view left, mode panel + outputs right.
