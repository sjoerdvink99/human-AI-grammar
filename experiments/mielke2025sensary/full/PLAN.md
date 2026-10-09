# PLAN — System X (touchless robotic ultrasound with AR force feedback)

The design describes a hardware system (robot arm, AR headset, foot pedals, vibrotactile
wristband). This web application realises every step of the design with **simulated
hardware** and a browser-based "AR" scene:

* `tool_3` (robot motion control software) → a Node simulation of a position-controlled robot
  holding an ultrasound probe over a soft-tissue phantom (`server/robotController.ts`).
* `tool_2` (force filtering / communication / vibrotactile signal generation on the external PC) →
  `server/forceBridge.ts` (Kalman filter, deviation, vibration pattern) and
  `client/driveSignal.ts` (audio synthesis — runs in the browser because that is where the sound card is).
* `tool_1` (AR visualisation + hand tracking) → the browser three.js scene (`client/*`).
* `tool_4` (vibrotactile wristband) → `client/wristband.ts`: an on-screen wristband that buzzes
  when the drive signal is on, plus `navigator.vibrate` where supported.

The design contains **no model steps** (every actor is a tool or the human), so no LLM call is
made; the Claude CLI provider requested by the experiment brief is therefore not needed (see NOTES.md).

## Stack (repository was empty — default chosen)

TypeScript everywhere. Vite + three.js for the client, Node (`tsx`) + `ws` for the server,
Vitest for tests. One WebSocket carries robot commands to the robot and state back to the AR app.

## Representations

| id | type | contents | file |
|---|---|---|---|
| robot_pose | `Pose` {position mm, orientation quaternion} spatial | probe tip pose in robot base frame | shared/types.ts, server/robotController.ts |
| ultrasound_image | canvas ImageData (visual) | simulated B-mode image from the probe pose | shared/ultrasoundSim.ts, client/ultrasoundView.ts |
| joint_torques | `number[7]` numeric | joint torque measurements (J^T F + noise) | server/robotController.ts |
| hand_motion | `HandMotion` {dx,dy,dz,drx,dry,drz} spatial | tracked pointer/hand deltas in hand frame | client/handTracking.ts |
| control_mode | `'idle' \| 'translate' \| 'rotate'` categorical | chosen by foot pedals (keys Z / X or on-screen pedals) | client/handTracking.ts |
| dummy_probe_pose | `Pose` spatial | ghost probe shown in the AR scene | client/dummyProbe.ts |
| robot_command | `RobotCommand` record {seq, target, maxLinVel, maxAngVel, t} | motion command | shared/types.ts, client/commandMapper.ts |
| target_force | number (N) instruction | slider, default 10 N | client/ui.ts → server config |
| force (force_1, force_2) | number (N) | force_1 = raw axial estimate from torques; force_2 = Kalman-filtered | server/robotController.ts, shared/kalman.ts |
| force_deviation | number (N) | force_2 − target_force | server/forceBridge.ts |
| screen_markers | four marker quads on the virtual ultrasound monitor | tracked to place the display | client/scene.ts, client/anchor.ts |
| head_pose | camera pose | operator viewpoint (right-drag to move head) | client/scene.ts |
| placement | `'screen' \| 'probe' \| 'head'` categorical | dropdown | client/ui.ts |
| visual_anchor | `Anchor` {position, quaternion, placement, tracked} | computed display pose | shared/anchor.ts |
| bar | three.js group | 2D bar, height = force, blue/green/red | client/barFeedback.ts |
| arrow | three.js group | 3D arrow, length/colour = deviation, direction = correction | client/arrowFeedback.ts |
| vibration_pattern | `VibrationPattern` record {kind, pulseMs, gapMs, pauseMs} | single/double pulses | shared/vibration.ts |
| drive_signal | Web Audio oscillator + gain envelope | inaudible (19 kHz) carrier, audible-monitor option | client/driveSignal.ts |
| wrist_vibration | on-screen wristband + navigator.vibrate | felt/seen vibration | client/wristband.ts |
| max_force | number, default 30 N | settings field | client/ui.ts → server config |
| force_limit_check | `'ok' \| 'exceeded'` | evaluation | shared/forceLimit.ts |

## Transformations in process order

| process | actor op | function | file |
|---|---|---|---|
| 1 | human specify | pointer drag/wheel + pedals → `HandTracker` | client/handTracking.ts |
| 1 | tool_1 translate | `applyHandMotion()` → dummy_probe_pose | client/dummyProbe.ts |
| 1 | tool_1 translate | `toRobotCommand()` | client/commandMapper.ts |
| 1 | tool_3 execute | `RobotController.execute()` + `step()` (moves robot, new torques; image via `renderUltrasound`) | server/robotController.ts |
| 2 | tool_3 translate | `estimateAxialForce()` torques → force_1 | server/robotController.ts |
| 2 | tool_2 modify | `Kalman1D.update()` → force_2 | shared/kalman.ts, server/forceBridge.ts |
| 2 | tool_2 translate | `forceDeviation()` | server/forceBridge.ts |
| 3 | tool_1 translate | `computeAnchor()` (marker tracking / registration / head-relative) | shared/anchor.ts |
| 4 | tool_1 translate | `BarFeedback.update()` | client/barFeedback.ts |
| 5 | tool_1 translate | `ArrowFeedback.update()` | client/arrowFeedback.ts |
| 6 | tool_2 translate | `vibrationPattern()` | shared/vibration.ts |
| 6 | tool_2 translate | `DriveSignal.play()` | client/driveSignal.ts |
| 6 | tool_4 execute | `Wristband.pulse()` | client/wristband.ts |
| 7 | tool_3 evaluate | `checkForceLimit()` on force_1 | shared/forceLimit.ts |
| 7 | tool_3 execute | `RobotController.protectiveRetract()` (stop, retract 10 mm opposite to applied force) | server/robotController.ts |

## Images
The design lists no images.

## Open choices and defaults taken
* Persistence: none (live system). Provider: none needed (no model steps).
* Layout: AR scene fills the left; right sidebar with live ultrasound, force chart, settings, pedals, wristband, status.
* Hand tracking: mouse/trackpad pointer stands in for the tracked hand (no webcam dependency).
* Foot pedals: hold **Z** = translate pedal, hold **X** = rotate pedal; on-screen pedals latch on click.
* Head pose: right-drag orbits the operator's viewpoint.
* Process 7 latch: after the retract the robot ignores commands until the dummy probe has been re-synced to the robot pose (done automatically by tool_1), so control resumes on the next pedal press.
