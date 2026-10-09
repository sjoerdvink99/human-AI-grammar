# System X — virtual camera studio

![Screenshot of the rebuilt app](screenshot.webp)

A browser app built from `design.json` (Human-AI grammar design, 12 processes). A simulated 3D scene (`scene_1`)
is filmed by a virtual camera that can be steered by hand, gaze, a viewfinder gesture, voice, a camera path or
automatically by the active speaker; a four-camera rig is cut automatically (event heat), by a human producer, or by
producer rules; the camera view can be recorded and played back, object traces replayed, and the scene overlaid on a
calibrated webcam image.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests for the deterministic tool steps
npm run build      # type check + production build
```

The design has **no model steps** — every transformation is a `human` interaction or deterministic `tool` code, so
the app needs no backend and no LLM. Speech-to-text (`tool_2 translate`) uses the browser's Web Speech API
(Chrome/Edge/Safari); in other browsers type the command instead.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| all | `scene_1` (artifact spatial) | `src/scene.ts` `SceneSim` |
| all | `camera_n` (artifact record), versions | `src/state.ts` `CameraRecord`, `CameraStore` (history + revert in `src/ui.ts` `CameraPanel`) |
| all | `[tool_1 translate]` → `view_n` | `src/render.ts` `SharedRenderer.render`, `CameraPanel.render` |
| P1 | `[human specify]` → `manual_controls_1` | `src/modes/common.ts` `ManualControlPanel` (sliders + keys) |
| P1 | `[tool_1 modify]` → `camera_2` | `src/camera.ts` `applyManualControls` |
| P2 | `[human select]` → `gaze_target_1` | `src/modes/p02_gaze.ts` (pointer dwell/click raycast, `AppContext.pick`) |
| P2 | `[tool_1 modify]` → `camera_3` | `src/camera.ts` `lookAtPoint` + `GoalFollower` |
| P3 | `[human specify]` → `viewfinder_gesture_1` | `src/modes/p03_viewfinder.ts` (drag rectangle) |
| P3 | `[tool_1 select]` → `gesture_targets_1` | `p03_viewfinder.ts` `objectsInRect` |
| P3 | `[tool_1 modify]` → `camera_4` | `src/camera.ts` `frameSphere` |
| P4 | `[human specify]` → `utterance_1` | `src/modes/p04_voice.ts` (hold-to-talk, mic meter) |
| P4 | `[tool_2 translate]` → `spoken_command_1` | `p04_voice.ts` Web Speech API (`SpeechRecognition`) |
| P4 | `[tool_1 extract]` → `voice_target_1` | `src/voice.ts` `parseVoiceCommand` |
| P4 | `[tool_1 modify]` → `camera_5` | `p04_voice.ts` `voiceShot` → `src/camera.ts` `shotFor` |
| P5 | `[human specify]` → `camera_path_1` | `src/modes/p05_path.ts` (floor clicks, height, look-at, duration) |
| P5 | `[tool_1 execute]` → `camera_6` | `p05_path.ts` `samplePath` (Catmull–Rom playback) |
| P6 | `microphone_levels_1*` | `SceneSim.update` (simulated turn-taking; optional real mic) |
| P6 | `[tool_1 select]` → `active_speaker_1` | `src/speaker.ts` `selectActiveSpeaker` |
| P6 | `[tool_1 modify]` → `camera_7` | `src/modes/p06_speaker.ts` → `shotFor` |
| P7 | `object_events_1*` | `SceneSim.pushEvent` (bounce, kick, wave, walk, speech + buttons) |
| P7 | `[tool_1 assign]` → `heat_values_1*` | `src/multicam.ts` `assignHeat` |
| P7 | `[tool_1 select]` → `hot_object_1` | `multicam.ts` `hottest` |
| P7 | `[tool_1 modify]` → `cameras_2*` | `multicam.ts` `aimRigs` |
| P7 | `[tool_1 select]` → `active_camera_1` | `multicam.ts` `chooseCamera` |
| P7–9 | `[tool_1 translate]` → `view_7` / `producer_view_1/2` | `src/modes/multicam_panel.ts` `MultiCamPanel.render` |
| P8 | `[human select]` → `camera_choice_1` | `src/modes/p08_producer.ts` (click monitor / keys 1–4) |
| P9 | `producer_rules_1` | `multicam.ts` `ProducerRules`, form in `src/modes/p09_rules.ts` |
| P9 | `[tool_1 select]` → `active_camera_2` | `multicam.ts` `ruleBasedCut` |
| P10 | `[tool_1 execute]` → `recording_1` | `src/modes/p10_record.ts` (MediaRecorder on `view_1` canvas) |
| P10 | `[tool_1 execute]` → `playback_1` | `p10_record.ts` `play` (`<video>`) |
| P11 | `[tool_1 extract]` → `object_traces_1` | `src/traces.ts` `extractTraces` |
| P11 | `[tool_1 translate]` → `replay_view_1` | `src/modes/p11_replay.ts` `draw` |
| P12 | `webcam_view_1` | `src/modes/p12_mixed.ts` (webcam, synthetic test photo, or upload) |
| P12 | `[human specify]` → `calibration_1` | `p12_mixed.ts` (click markers A–D) |
| P12 | `[tool_1 modify]` → `aligned_camera_1` | `src/calibrate.ts` `poseFromHomography` |
| P12 | `[tool_1 translate]` → `mixed_reality_view_1` | `p12_mixed.ts` `render` (webcam + transparent scene overlay) |
