# PLAN — System X (WebXR virtual cinematography toolkit)

The design has 12 processes. All of their transformations are done by a human, by `tool_1` (the toolkit), or by `tool_2` (a speech recognition library).
**The design contains no `[model …]` step**, so no model calls are needed. The rule "every model step goes through the Claude CLI" therefore applies to nothing. I will not add model steps, because the design does not have any.

## Stack (repository was empty)

| Choice | Default taken |
| --- | --- |
| Build | Vite 6 + TypeScript, no backend (everything is deterministic and runs client-side) |
| 3D / XR | three.js 0.187 with WebXR (`VRButton`, controllers, hand tracking) |
| UI | plain DOM + CSS. There are many small control panels and no heavy shared state, so a framework adds little |
| Tests | vitest for pure logic (command parsing, heat, speaker selection, switching rules, calibration solver, track interpolation, stabilization) |
| tool_2 | Web Speech API (`SpeechRecognition`), with a typed-command fallback when it is not supported |
| Persistence | in memory. Recordings are Blobs (download link); 3D traces can be exported/imported as JSON |
| Layout | left: operator's 3D view with a mode toolbar and a camera strip; right: Preview monitor (operated camera), Program monitor (producer output), and tabbed control panels |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| scene | `World` (three.js Scene + `SceneObject[]` registry) | environment, meeting area with 4 participants, sports field with players + ball, props, robot, networked remote operators | `src/scene/world.ts` |
| camera / cameras | `VCamera` record / `VCamera[]` | id, name, pose (position, yaw/pitch/roll), fov, zoom, focusDistance, aperture, targetId, targetSource, targetChangedAt, stabilization, smoothing, axis locks, kind | `src/camera/cameras.ts` |
| manual_controls | `ManualControls` record | translation/rotation deltas or absolute grab pose, fov/zoom deltas, source (keyboard, mouse, VR controller) | `src/processes/p1_manual.ts` |
| view | canvas of the operated camera (Preview) | rendered image | `src/render/views.ts` |
| gaze_target | `SceneObject` + hit point | ray from the HMD forward vector (VR) or the mouse pointer (desktop) | `src/processes/p2_gaze.ts` |
| viewfinder_gesture | `{corners: 2D rect in NDC, from: 'hands'|'controllers'|'mouse'}` | two-hand thumb/index frame, or a drag rectangle | `src/processes/p3_viewfinder.ts` |
| gesture_targets | `SceneObject[]` | objects whose projection lies inside the frame | same |
| utterance | MediaStream audio (mic) | push-to-talk audio | `src/processes/p4_voice.ts` |
| spoken_command | string | transcript | same |
| voice_target | `{objectId, verb}` record | object named in the command | `src/processes/commandParser.ts` |
| camera_path | `Vector3[]` | drawn track points | `src/processes/p5_track.ts` |
| microphone_levels | `number[]` (0..1 per participant) | simulated per participant + optional real mic | `src/processes/p6_speaker.ts` |
| active_speaker | `{participantId, level}` | participant above threshold | same |
| object_events | `ObjectEvent[]` | move/collision/throw/catch/sound with magnitude | `src/scene/world.ts` |
| heat_values | `Map<objectId, number>` | decaying activity scores | `src/processes/p7_activity.ts` |
| hot_object | `{objectId, heat}` | max heat | same |
| active_camera | `{cameraId, reason}` | camera sent to program | `src/processes/switching.ts` |
| camera_choice | `{cameraId, via: 'click'|'dwell'}` | operator pick | `src/processes/p8_manualSwitch.ts` |
| producer_rules | `ProducerRules` record | mode (round-robin/proximity/recent-target/heat), min/max shot, transition cut/fade, fade duration, candidate cameras | `src/processes/switching.ts` |
| producer_view | Program canvas | output feed incl. transitions | `src/render/views.ts` |
| recording | `Recording {blob, url, mime, duration}` | MP4 when supported (fallback WebM) | `src/processes/p10_video.ts` |
| playback | `<video>` element | playback in the interface | same |
| object_traces | `TraceFrame[]` (t, transforms per dynamic object) | 3D recording | `src/processes/p11_scene3d.ts` |
| replay_view | scene driven by traces + timeline | replay in VR/desktop | same |
| webcam_view | `<video>` from getUserMedia | live webcam | `src/processes/p12_mixedReality.ts` |
| calibration | 3 × (2D webcam point, 3D scene point) | three-point calibration | same |
| aligned_camera | `VCamera` (kind `mixed-reality`) | pose solved from the calibration | `src/processes/calibrationSolver.ts` |
| mixed_reality_view | canvas: webcam + virtual objects (transparent background) | composite | `src/render/views.ts` |

## Transformations

| # | step | implementation |
| --- | --- | --- |
| 1 | human specify → manual_controls | keyboard/mouse on Preview, gizmo drag (TransformControls), VR squeeze-grab + thumbstick zoom |
| 1 | tool_1 modify → camera_2 | `applyManualControls()` with stabilization filter, axis locks, smoothing |
| 1–7 | tool_1 translate → view | `Views.renderCamera()` (with bokeh DoF) |
| 2 | human select → gaze_target | `GazeAutofocus.update()` raycast from head/pointer |
| 2 | tool_1 modify → camera_3 | focusDistance = distance(camera, hit) |
| 3 | human specify → viewfinder_gesture | hand-tracking frame detector / two controller triggers / Shift-drag rectangle |
| 3 | tool_1 select → gesture_targets | `selectObjectsInFrame()` projection test |
| 3 | tool_1 modify → camera_4 | `frameObjects()` moves + aims the camera to fit the bounding sphere |
| 4 | human specify → utterance | push-to-talk button / `V` key / left-controller X button |
| 4 | tool_2 translate → spoken_command | `SpeechRecognition` (fallback: text field) |
| 4 | tool_1 extract → voice_target | `parseCommand()` fuzzy name/alias match |
| 4 | tool_1 modify → camera_5 | set target (aim + track + focus) |
| 5 | human specify → camera_path | Track mode: click surfaces (desktop) / trigger at controller (VR) |
| 5 | tool_1 execute → camera_6 | Catmull-Rom path with easing (smoothing) and duration |
| 6 | tool_1 select → active_speaker | `selectActiveSpeaker()` threshold + hold time |
| 6 | tool_1 modify → camera_7 | aim camera at the speaker's head |
| 7 | tool_1 assign → heat_values | `assignHeat()` from events + motion with decay |
| 7 | tool_1 select → hot_object | argmax |
| 7 | tool_1 modify → cameras_2 | target all activity cameras at hot object |
| 7 | tool_1 select → active_camera_1 | `selectCamera('proximity')` among activity cameras |
| 8 | human select → camera_choice | click thumbnail/gizmo, or gaze dwell 1.5 s on gizmo |
| 8/9 | tool_1 translate → producer_view | Program compositor (cut / crossfade) |
| 9 | tool_1 select → active_camera_2 | `AutoSwitcher.tick()` with producer_rules |
| 10 | tool_1 execute → recording | MediaRecorder on the Program canvas, manual or auto (track run / auto switching) |
| 10 | tool_1 execute → playback | `<video>` in the Capture tab |
| 11 | tool_1 extract → object_traces | per-frame transforms of dynamic + networked objects |
| 11 | tool_1 translate → replay_view | replay mode with a timeline that drives the scene |
| 12 | human specify → calibration | click 3 points on the webcam image + 3 matching points in the 3D view |
| 12 | tool_1 modify → aligned_camera | 6-DoF reprojection least squares (Levenberg–Marquardt, multi-start) |
| 12 | tool_1 translate → mixed_reality_view | webcam frame + virtual render with transparent background |

## Images
The design has no images.

## Open choices (defaults taken)
See NOTES.md for the full list. The main ones: client-only app; simulated meeting microphones (real microphone optional for one participant); simulated sports activity; BroadcastChannel between tabs to provide "networked objects"; Web Speech API for tool_2.
