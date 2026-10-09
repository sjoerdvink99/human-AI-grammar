# System X — teleoperated robotic ultrasound with force feedback (simulation)

![Screenshot of the rebuilt app](screenshot.webp)

A browser simulation built from `design.json`: an operator moves a hand-held
dummy probe, a robot arm holding an ultrasound probe follows, the contact force
is estimated from the robot's joint torques, and the deviation from a target
force is fed back as a **bar** and an **arrow** anchored in a simulated headset
view of the operator's monitor, and as a **wrist vibration** (audio drive
signal). A safety check retracts the robot when a force limit is exceeded.

## Run

```bash
npm start          # http://localhost:5173  (PORT=… to change)
npm test           # node --test, pure tool steps
npm run typecheck  # tsc on the JSDoc-typed sources
```

No dependencies to install (Node ≥ 20, TypeScript only for `typecheck`).

How to use: drag down in the **hand pad** to press the probe into the patient;
aim for the green band (target force). Scroll or Q/E to tilt. `2` = fine mode,
hold Space to clutch. Change the placement of the feedback, turn the head with
the head-pose sliders, and click **Connect wrist actuator** to hear the
vibration drive signal. Push past the max force to trigger a retract; lift the
probe to release it.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[human specify]` → hand_motion, control_mode | hand pad / keys / mode buttons, `public/js/main.js` |
| 1 | `[tool_1 translate]` → dummy_probe_pose | `translateHandToDummyProbe`, `public/js/p1_teleop.js` |
| 1 | `[tool_1 translate]` → robot_command | `translateDummyProbeToCommand`, `public/js/p1_teleop.js` |
| 1 | `[tool_3 execute]` → robot_pose, ultrasound_image, joint_torques (loop) | `executeRobotCommand` (`p1_teleop.js`), `renderUltrasound` (`ultrasound.js`) |
| 2 | `[tool_3 translate]` → force_1 | `translateTorquesToForce`, `public/js/p2_force.js` |
| 2 | `[tool_2 modify]` → force_2 | `modifyForceFilter`, `public/js/p2_force.js` |
| 2 | `[tool_2 translate]` → force_deviation | `translateForceDeviation`, `public/js/p2_force.js` |
| 3 | `[tool_1 translate]` → visual_anchor | `detectScreenMarkers`, `computeHomography`, `translateVisualAnchor`, `public/js/p3_anchor.js` |
| 4 | `[tool_1 translate]` → bar | `translateBar`, `public/js/p4_bar.js` |
| 5 | `[tool_1 translate]` → arrow | `translateArrow`, `public/js/p5_arrow.js` |
| 6 | `[tool_2 translate]` → vibration_pattern | `translateVibrationPattern`, `public/js/p6_vibration.js` |
| 6 | `[tool_2 translate]` → drive_signal | `translateDriveSignal`, `public/js/p6_vibration.js` |
| 6 | `[tool_4 execute]` → wrist_vibration | `executeWristVibration`, `public/js/p6_vibration.js` |
| 7 | `[tool_3 evaluate]` → force_limit_check | `evaluateForceLimit`, `public/js/p7_safety.js` |
| 7 | `[tool_3 execute]` → robot_pose_2 | `executeRetract`, `public/js/p7_safety.js` |

State fields in `public/js/state.js` are named after the design identifiers.
All processes run every animation frame in `main.js` (`tick`).

The design has no model steps. `server/model.mjs` exports `callModel`, the one
function that would wrap a model provider (the local `claude -p --output-format
json` CLI); nothing calls it.
