# NOTES — decisions the design did not determine

The design fixes the steps, actors, representations and a few numbers (30 N maximum, 10 mm retract,
Kalman filter, double vs single pulses, blue/green/red bar). Everything below was my choice.

## Overall approach
- **Hardware simulation.** The design describes a physical system. A web app cannot drive a robot,
  headset or wristband, so all hardware is simulated: tool_3 is a Node robot simulator, tool_2 is a
  Node module ("external PC") plus browser audio, tool_1 is a browser three.js scene standing in for the
  AR headset, and tool_4 is an on-screen wristband plus `navigator.vibrate`.
- **No model steps.** Every actor in the design is `human` or `tool`, so there is nothing generative to
  implement. I did **not** add the `claude -p` provider function the experiment brief describes, because
  it would have no caller and the skill says not to add steps. If a model step is added later, a single
  `callModel(prompt, schema)` wrapper around `claude -p --output-format json` (with `CLAUDECODE` removed
  from the environment) would belong in `server/`.
- **Process triggers.** Processes 2 and 7 run on every 100 Hz simulation tick on the server. Process 6
  runs on the same tick when vibrotactile feedback is on. Processes 3, 4 and 5 run on every browser frame
  while visual feedback is on, and only the selected one of 4 or 5 is shown. Process 1 sends commands at
  up to 30 Hz while a pedal is held.

## Libraries and stack
- TypeScript everywhere; Vite for the client, `tsx` to run the server, `ws` for WebSocket, three.js
  (with OrbitControls) for the AR scene, Vitest for tests, `concurrently` for `npm run dev`.
- Plain DOM and CSS, no UI framework. State lives in module variables in `client/main.ts`.
- No persistence. The design describes a live system.

## Data formats
- `robot_pose`, `dummy_probe_pose`: `{position {x,y,z} mm, orientation quaternion}` in a robot base
  frame with z up. The probe axis is local −z. The pose is the probe tip.
- `joint_torques`: 7 numbers (Nm), simulated as `τ = Jᵀ F_ext + N(0, 0.25 Nm)` with a made-up
  pose-dependent 7×3 Jacobian.
- `force_1`: least-squares `F = (J Jᵀ)⁻¹ J τ`, projected on the probe axis.
- `force_2`: 1D random-walk Kalman filter (q = 0.02, r = 0.4 per 10 ms step).
- `force_deviation` = force_2 − target_force. "Near target" means within ±1.0 N. The same band is used
  for the bar colour, the arrow and the vibration pattern.
- `hand_motion`: `{dx,dy,dz mm, drx,dry rad (robot-frame tilt), drz rad (twist about the probe)}`.
- `control_mode`: `idle | translate | rotate`.
- `robot_command`: `{seq, target pose, maxLinVel 80 mm/s, maxAngVel 1.2 rad/s, t}`.
- `placement`: `screen | probe | head`. `visual_anchor`: `{placement, world position (m), quaternion, tracked}`.
- `vibration_pattern`: `{kind none|double|single, pulseMs 90, gapMs 90, pauseMs, deviation}`. The pause
  goes linearly from 1000 ms at 1 N deviation to 120 ms at 10 N or more. There is no vibration within
  ±1 N or without contact.
- `drive_signal`: a Web Audio sine carrier at 19 kHz (inaudible), gated on for each pulse with 5 ms
  ramps. An "audible monitor" option switches it to 200 Hz.
- `force_limit_check`: `ok | exceeded`, evaluated on the unfiltered force_1, as the design's process 7 uses force_1.
- Message protocol: JSON over `/ws`. The client sends `robot_command` and `config`. The server streams
  `state` at 30 Hz.

## Simulation details (invented)
- Patient phantom: a Gaussian dome (20 mm high) on a table. Tissue force = 0.6·d + 0.01·d² N for d mm of
  indentation, along the surface normal. Embedded vessels, an organ and a cyst feed the ultrasound
  simulator.
- Ultrasound image: 128×160 B-mode-like image, 50 mm wide and 70 mm deep. It uses procedural speckle,
  attenuation, a bright skin line, dark vessels and a bright organ capsule. It is black with
  reverberation when out of contact, and contact quality improves with force up to ~4 N. It is rendered
  in the browser from robot_pose (an image from the simulated probe, shown in the sidebar and on the
  virtual monitor).
- Robot motion: velocity-limited straight-line and slerp motion toward the commanded pose, inside a
  workspace box. Tilt is limited to 50° from vertical.
- Force-limit behaviour: retract at 25 mm/s. The robot then stays **latched** and ignores commands until
  a command arrives that matches its current pose. The AR app resyncs the dummy probe to the robot
  automatically during the stop, so control resumes on the next pedal press. The design says only
  "stops the interaction".
- Screen-marker tracking: the four corner markers count as detected when all are in the camera frustum
  and the monitor faces the camera, with ±1 mm jitter. When tracking is lost, the last anchor is kept
  and flagged "markers not visible".
- Registration: a fixed transform from robot base (mm, z up) to world (m, y up), with the robot origin
  at the phantom centre, 0.8 m above the floor.

## Interaction details
- **Hand tracking → pointer.** Pointer movement over the scene is the hand. No click is needed, because
  the pedal is the clutch. Translation is relative to the view: horizontal screen motion moves the probe
  along the operator's right, vertical motion moves it along the viewing direction. Gains are 0.25 mm/px,
  0.006 rad/px and 0.03 mm per wheel unit. R/F keys push or retract at 15 mm/s for fine force control.
- **Foot pedals → keys Z/X** (hold), or on-screen pedals that latch on click. Pressing both counts as idle.
- **Head pose → right-drag** orbits the camera. Zoom and pan are disabled so the wheel stays free for
  the hand.
- The dummy probe is a translucent cyan ghost, visible while a pedal is held or the robot is moving.
- Audio needs an explicit "Enable audio output" click because of browser autoplay rules. The wristband
  visual pulses even without audio, driven by the same envelope schedule.

## Visual design and layout
- The AR scene fills the left. A 380 px dark sidebar on the right holds the ultrasound image, a contact
  force card (numbers and a 10 s chart), settings, pedals and wristband, and a collapsible "Representations
  (live)" panel that shows every design identifier.
- Bar: 4.5 × 20 cm in the scene, scaled 0 to max_force, with a white target tick and a text label above it.
  Colours: blue #3b82f6, green #22c55e, red #ef4444.
- Arrow: 3D shaft and cone, 3 to 16 cm long (9 mm per N). Colour goes from green toward blue (too little)
  or red (too much). It points along the probe axis to press harder and against it to back off, in world
  space at every placement. A green ring replaces it when the force is on target.
- Anchors: 16 cm to the right of the monitor's right edge (screen); 11 cm above the probe tip, facing the
  head (probe); 24 cm right, 10 cm down and 75 cm ahead in the head frame (head).
- Chart: filtered force (blue, 2 px) and raw estimate (orange, 1 px) from the dataviz reference palette,
  with dashed target and max lines, a legend, and a hover crosshair and tooltip.

## Verification performed
- `npm run typecheck`, `npm test` (15 tests across processes 1, 2, 3, 6 and 7 and the ultrasound simulator)
  and `npm run build` pass.
- A scripted WebSocket walkthrough moved the robot into the tissue and observed force_1/force_2, the
  deviation, double then single vibration patterns with shrinking pauses, a protective stop with a ~10 mm
  retract at >30 N, the latch, and resume after resync.
- A headless Chromium run held the pedal and pushed the probe down. It confirmed the bar beside the
  monitor (screen markers), the arrow over the probe, the head-anchored bar, the protective-stop alert,
  the ultrasound image and the chart. Actual sound and vibration output were not checked: headless
  Chromium has no audio device, and `navigator.vibrate` needs a real tap.

## Did the design remind me of a published system?
Yes, in general terms. It strongly resembles academic work on **touchless, AR (HoloLens-2-style)
teleoperation of a robotic ultrasound arm with substituted force feedback**. That line of work usually
uses a 7-DOF collaborative arm such as a Franka Emika Panda, which reports joint torques and has its
contact force estimated from them. I cannot name a specific paper (title or authors) with confidence,
so I did not base the build on a known paper's details.

Choices that came from that background knowledge rather than from the design:
- **7 joint torques** and a Jacobian-based force estimate. The design says only "torque measurements
  from the robot's joints"; 7 comes from the Panda-class arms such systems use.
- **ArUco-like square fiducials** at the monitor corners for `screen_markers`. The design says only
  "visual markers".
- The **head-anchored, HoloLens-style HUD** placement offsets, and treating the browser camera as a
  headset.
- Splitting the foot pedals into **translate vs rotate** modes. The design says only "the motion mode
  chosen with the foot pedals".
- A **high-frequency (19 kHz) carrier** for the "inaudible audio signal", from how audio-driven haptic
  actuators are usually driven. The exact frequency is my choice.

Everything else is either specified by the design or my own invention, as listed above.
