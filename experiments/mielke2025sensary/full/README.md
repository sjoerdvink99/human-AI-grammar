# System X — touchless robotic ultrasound with AR force feedback

![Screenshot of the rebuilt app](screenshot.webp)

A web implementation of the design in `design.json`. The robot, ultrasound probe, AR headset, foot
pedals and vibrotactile wristband are simulated: the robot controller and external PC run in a Node
server, and the AR application runs in the browser as a three.js scene.

## Run

```bash
npm install
npm start          # builds the client and serves everything on http://localhost:8787
# or, for development with hot reload:
npm run dev        # server on :8787, Vite client on http://localhost:5173
npm test           # unit tests of the deterministic pipeline
npm run typecheck
```

## Controls

| Input | Stands in for |
|---|---|
| Pointer movement over the scene | tracked hand movement (`hand_motion`) |
| Hold **Z** / click the *Translate* pedal | foot pedal → `control_mode = translate` |
| Hold **X** / click the *Rotate* pedal | foot pedal → `control_mode = rotate` |
| Wheel or **R**/**F** (translate) | move the probe up/down (into the patient) |
| Wheel (rotate) | twist about the probe axis |
| Right-drag | move the operator's head (`head_pose`) |

Settings in the sidebar: target force, max force (default 30 N), visual feedback (off / bar / arrow),
placement (screen / probe / head), vibrotactile on/off, audible monitor, and *Enable audio output*
(the browser needs a click before it can play the drive signal).

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 Touchless probe manipulation | `[human specify]` → hand_motion, control_mode | `client/handTracking.ts` (`HandTracker`) |
| | `[tool_1 translate]` → dummy_probe_pose | `client/dummyProbe.ts` (`applyHandMotion`) |
| | `[tool_1 translate]` → robot_command | `client/commandMapper.ts` (`toRobotCommand`) |
| | `[tool_3 execute]` → robot_pose, ultrasound_image, joint_torques | `server/robotController.ts` (`RobotController.execute`, `step`); image `shared/ultrasoundSim.ts` |
| 2 Estimate contact force | `[tool_3 translate]` → force_1 | `server/robotController.ts` (`estimateAxialForce`) |
| | `[tool_2 modify]` → force_2 | `shared/kalman.ts` (`Kalman1D`), called in `server/forceBridge.ts` |
| | `[tool_2 translate]` → force_deviation | `server/forceBridge.ts` (`forceDeviation`) |
| 3 Position AR force visualization | `[tool_1 translate]` → visual_anchor | `shared/anchor.ts` (`computeAnchor`); markers & head pose from `client/scene.ts` |
| 4 Display bar force feedback | `[tool_1 translate]` → bar | `client/barFeedback.ts` |
| 5 Display arrow force feedback | `[tool_1 translate]` → arrow | `client/arrowFeedback.ts` |
| 6 Vibrotactile force feedback | `[tool_2 translate]` → vibration_pattern | `shared/vibration.ts` (`vibrationPattern`), called in `server/forceBridge.ts` |
| | `[tool_2 translate]` → drive_signal | `client/driveSignal.ts` (`DriveSignal`) |
| | `[tool_4 execute]` → wrist_vibration | `client/wristband.ts` (`Wristband.pulse`) |
| 7 Force-limit protection | `[tool_3 evaluate]` → force_limit_check | `shared/forceLimit.ts` (`checkForceLimit`) in `RobotController.step` |
| | `[tool_3 execute]` → robot_pose_2 | `RobotController.protectiveRetract` + `retractPose` |

Wiring between the processes is in `client/main.ts` (AR app) and `server/index.ts` (robot + PC, 100 Hz
simulation, 30 Hz state stream over `/ws`). The *Representations (live)* panel in the sidebar shows the
current value of every identifier in the design.

The design has no model steps, so the application makes no LLM calls.
