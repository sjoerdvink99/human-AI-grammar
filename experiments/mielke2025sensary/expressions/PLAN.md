# PLAN — System X (teleoperated robotic ultrasound with force feedback)

The design (`design.json`) has no goal, description, representation descriptions,
references, or images. Its seven processes describe a **teleoperated robot that
holds an ultrasound probe**: an operator moves a tracked "dummy probe" by hand,
the robot follows, joint torques are turned into a contact force, and the
deviation from a target force is fed back as an on-screen **bar**, an
**arrow** (anchored in a head-mounted / AR view via screen markers and head pose)
and a **wrist vibration**. A safety check retracts the robot when a maximum force
is exceeded.

There is no real robot, tracker, headset or vibrotactile actuator, so the app is
a **browser simulation**: a planar 3-DoF robot arm over a patient phantom, a
procedurally generated B-mode ultrasound image, a simulated headset view of the
operator's monitor, and WebAudio as the actuator drive signal.

**No step in the design is a model step** (every actor is `human` or `tool_n`).
So no model is called at runtime. The swappable provider function that wraps
`claude -p --output-format json` (CLAUDECODE removed) is still provided in
`server/model.mjs`, but nothing in the design calls it.

## Stack (recommended default, taken)

- Zero-dependency: Node 20 static server (`server.mjs`), vanilla ES modules in
  the browser, Canvas 2D + CSS `matrix3d` for the headset view, WebAudio for
  the drive signal.
- JS with `// @ts-check` + JSDoc, type-checked by `tsc --noEmit`.
- Tests: `node --test` on the pure tool modules.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| robot_pose (1, 2) | artifact spatial | probe tip pose `{x, z, theta}` (m, rad) + joint angles `q[3]` | `public/js/state.js`, `p1_teleop.js`, `p7_safety.js` |
| ultrasound_image | artifact visual | 128×160 grayscale B-mode `ImageData`, drawn on the monitor | `public/js/ultrasound.js` |
| joint_torques | artifact numeric | `[τ1, τ2, τ3]` N·m (noisy external torques) | `p1_teleop.js` |
| hand_motion | instruction spatial | accumulated hand displacement `{dx, dz, dtheta}` from the hand pad / keys | `main.js` (UI), `state.js` |
| control_mode | instruction categorical | `coarse` \| `fine` \| `clutch` | `state.js`, buttons in `index.html` |
| dummy_probe_pose | artifact spatial | pose of hand-held dummy probe in operator frame `{x, z, theta}` | `p1_teleop.js` |
| robot_command | instruction record | `{seq, t, target:{x,z,theta}, mode, stiffness}` | `p1_teleop.js` |
| target_force | instruction numeric | desired contact force, N (slider) | `state.js` |
| force (1, 2) | artifact numeric | force_1 raw axial contact force from torques; force_2 low-pass filtered | `p2_force.js` |
| force_deviation | artifact numeric | `force_2 − target_force`, N | `p2_force.js` |
| screen_markers | artifact visual | four fiducial markers on the monitor corners; detected as view-pixel points | `p3_anchor.js` |
| head_pose | artifact spatial | operator head `{x, y, z, yaw, pitch}` (sliders + optional sway) | `state.js`, `p3_anchor.js` |
| placement | instruction categorical | `probe` \| `image` \| `head` | buttons |
| visual_anchor | artifact spatial | `{x, y, scale, axis, placement, tracked}` in headset-view pixels | `p3_anchor.js` |
| bar | artifact visual | vertical force bar with target band, drawn at the anchor | `p4_bar.js` |
| arrow | artifact visual | push/ease-off arrow, length ∝ deviation, drawn at the anchor | `p5_arrow.js` |
| vibration_pattern | instruction record | `{kind, carrierHz, pulseHz, amplitude}` | `p6_vibration.js` |
| drive_signal | instruction audio | WebAudio oscillator + gain envelope (also plotted as waveform) | `p6_vibration.js` |
| wrist_vibration | artifact haptic | actuator output (audio out + `navigator.vibrate` + on-screen wrist indicator) | `p6_vibration.js` |
| max_force | instruction numeric | force limit, N (slider) | `state.js` |
| force_limit_check | evaluation categorical | `ok` \| `exceeded` | `p7_safety.js` |

## Transformations (process order)

| # | Actor op | Function | File |
| --- | --- | --- | --- |
| P1 | human specify | hand pad drag / wheel / keys + mode buttons → `hand_motion`, `control_mode` | `main.js` |
| P1 | tool_1 translate | `translateHandToDummyProbe` | `p1_teleop.js` |
| P1 | tool_1 translate | `translateDummyProbeToCommand` | `p1_teleop.js` |
| P1 | tool_3 execute | `executeRobotCommand` (impedance-controlled robot + tissue contact + torques) and `renderUltrasound` → loop to start | `p1_teleop.js`, `ultrasound.js` |
| P2 | tool_3 translate | `translateTorquesToForce` (solve Jᵀw = τ) | `p2_force.js` |
| P2 | tool_2 modify | `modifyForceFilter` (1st-order low-pass) | `p2_force.js` |
| P2 | tool_2 translate | `translateForceDeviation` | `p2_force.js` |
| P3 | tool_1 translate | `detectScreenMarkers` + `computeHomography` + `translateVisualAnchor` | `p3_anchor.js` |
| P4 | tool_1 translate | `translateBar` (draw) | `p4_bar.js` |
| P5 | tool_1 translate | `translateArrow` (draw) | `p5_arrow.js` |
| P6 | tool_2 translate | `translateVibrationPattern` | `p6_vibration.js` |
| P6 | tool_2 translate | `translateDriveSignal` | `p6_vibration.js` |
| P6 | tool_4 execute | `executeWristVibration` | `p6_vibration.js` |
| P7 | tool_3 evaluate | `evaluateForceLimit` | `p7_safety.js` |
| P7 | tool_3 execute | `executeRetract` → `robot_pose_2` | `p7_safety.js` |

Triggers (none given by the design): all processes run every animation frame,
in the order P1 → P2 → P7 → P3 → P4/P5 → P6. P1's loop is the frame loop.

## Images

None in the design.

## Open choices and defaults

- Model provider: none needed; `server/model.mjs` wraps the Claude CLI for future model steps.
- Persistence: none (live control loop, no history beyond a 10 s force plot).
- Layout: large simulated headset view on the left; controls/telemetry on the right.
- Feedback channels: bar, arrow and vibration all on by default, each toggleable.
