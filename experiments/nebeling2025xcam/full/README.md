# System X — WebXR virtual cinematography toolkit

![Screenshot of the rebuilt app](screenshot.webp)

A browser toolkit for operating virtual cameras during a live 3D/VR experience. It is built from `design.json` (Human-AI grammar design, 12 processes).
It combines manual camera control with event-based and heuristic automation (gaze autofocus, viewfinder gestures, voice targeting, tracks, active-speaker and activity targeting, manual/automatic multicamera switching), video and 3D capture with replay, and mixed-reality webcam alignment.

```bash
npm install
npm run dev          # http://localhost:5173  (desktop: everything works with mouse + keyboard)
npm run dev:https    # HTTPS on the LAN, so a standalone headset can enter VR ("Enter VR" button)
npm test             # unit tests for the deterministic tool_1 logic
npm run build        # type-check + production build
```

Chrome or Edge is recommended. Speech recognition (Web Speech API) is available there, and MediaRecorder writes MP4. Other browsers fall back to a typed command and WebM.
Open the app in a second tab to get a *networked* remote operator in the scene (used by 3D capture).

## Layout

- **Left:** the operator's view of the scene. Toolbar modes: Navigate, Move camera, Frame, Draw track, Calibrate MR. Below it is the camera strip: click a camera to put it on Program, ✎ to operate it.
- **Right:** **Preview** (blue, the operated camera = `view`) and **Program** (red, `producer_view`), followed by tabs: Camera (P1, P2), Targeting (P3, P4, P6, P7), Track (P5), Producer (P8, P9), Capture (P10, P11), Mixed reality (P12), and Log (every transformation as it fires, labelled with its process).

## Design → code map

The design contains **no model steps**. Every transformation is done by a human, by `tool_1` (this toolkit), or by `tool_2` (speech recognition), so the app makes no LLM calls.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Manual camera control | human specify → `manual_controls` | `src/processes/p1_manual.ts` (`ManualControl` keyboard/mouse/gizmo/sliders), `src/xr.ts` (VR grab, thumbstick) |
| | tool_1 modify → `camera_2` | `CameraRig.applyManualControls` + `CameraRig.update` (stabilization, smoothing, axis locks) in `src/camera/cameras.ts` |
| | tool_1 translate → `view_1` | `Views.render` → `views.preview` in `src/render/views.ts` |
| 2 Gaze-based autofocus | human select → `gaze_target` | `GazeAutofocus.select` (`src/processes/p2_gaze.ts`, ray from `gaze.ts`) |
| | tool_1 modify → `camera_3` | `GazeAutofocus.update` (focus pull) |
| 3 Gesture-based viewfinding | human specify → `viewfinder_gesture` | `Viewfinder` Shift-drag / Frame mode, `Viewfinder.updateHands` (thumb+index of both hands), both triggers in `xr.ts` |
| | tool_1 select → `gesture_targets` | `Viewfinder.select` / `selectInFrame` |
| | tool_1 modify → `camera_4` | `Viewfinder.modify` (dolly or zoom to fit) |
| 4 Voice-directed targeting | human specify → `utterance` | `VoiceTargeting.pushToTalk` (button, V key, left X button) |
| | tool_2 translate → `spoken_command` | `SpeechRecognizer` (Web Speech API), with a typed fallback |
| | tool_1 extract → `voice_target` | `parseCommand` in `src/processes/commandParser.ts` |
| | tool_1 modify → `camera_5` | `VoiceTargeting.modify` |
| 5 Camera motion along a track | human specify → `camera_path` | `TrackMotion.addPoint` (`src/processes/p5_track.ts`; VR right trigger) |
| | tool_1 execute → `camera_6` | `TrackMotion.start/update` (Catmull-Rom, eased) |
| 6 Active-speaker tracking | tool_1 select → `active_speaker` | `selectActiveSpeaker` (`src/processes/p6_speaker.ts`) over `microphone_levels` |
| | tool_1 modify → `camera_7` | `ActiveSpeakerTracking.update` → `setTarget` |
| 7 Activity-based targeting | tool_1 assign → `heat_values` | `assignHeat` (`src/processes/p7_activity.ts`) over `object_events` from `World` |
| | tool_1 select → `hot_object` | `selectHotObject` |
| | tool_1 modify → `cameras_2` | `ActivityTargeting.update` (all activity cameras target it) |
| | tool_1 select → `active_camera_1` | `ActivityTargeting.maybeCut` → `selectCamera('proximity')` |
| 8 Manual multicamera switching | human select → `camera_choice` | `ManualSwitching.select` (strip click, gizmo click, gaze dwell) in `src/processes/p8_manualSwitch.ts` |
| | tool_1 translate → `producer_view_1` | `Views.cutTo` + Program compositor (cut / crossfade) |
| 9 Automatic multicamera switching | tool_1 select → `active_camera_2` | `AutoSwitcher.update` + `selectCamera` (round-robin, proximity, recent target, heat) in `src/processes/switching.ts` |
| | tool_1 translate → `producer_view_2` | `Views.cutTo` |
| 10 Video capture and playback | tool_1 execute → `recording_1` | `VideoCapture.start/stop` (MediaRecorder, MP4 preferred) in `src/processes/p10_video.ts` |
| | tool_1 execute → `playback_1` | `VideoCapture.play` (in-app `<video>`) |
| 11 3D capture and replay | tool_1 extract → `object_traces_1` | `SceneCapture.sample` in `src/processes/p11_scene3d.ts` (dynamic + networked objects from `src/net.ts`) |
| | tool_1 translate → `replay_view_1` | `SceneCapture.startReplay/apply` (drives the live scene; timeline, speed, trails, JSON export/import) |
| 12 Mixed reality alignment | human specify → `calibration_1` | `MixedReality.setImagePoint` (click webcam image) + `setWorldPoint` (Calibrate mode) in `src/processes/p12_mixedReality.ts` |
| | tool_1 modify → `aligned_camera_1` | `solveCameraPose` (LM reprojection solver) in `src/processes/calibrationSolver.ts` |
| | tool_1 translate → `mixed_reality_view_1` | `Views.draw` for `kind: 'mixed-reality'` cameras (webcam + virtual objects on a transparent background) |

The representation types are in `src/types.ts`. `scene` lives in `src/scene/world.ts`, and `camera`/`cameras` in `src/camera/cameras.ts`.
