# NOTES — decisions the design did not determine

`design.json` has seven processes and nothing else: no goal, no description,
no representation descriptions, no process descriptions, no references, no
images. Everything below was my choice.

## Domain interpretation

- **What the system is.** I read the identifiers as a teleoperated robotic
  ultrasound system: the operator holds a tracked *dummy probe*, a robot holds
  the real probe on a patient, joint torques give the contact force, and force
  feedback is delivered visually (bar, arrow) in a head-mounted / AR view
  anchored by *screen markers* and *head pose*, and haptically on the wrist.
- **Simulation instead of hardware.** No robot, tracker, headset or actuator
  exists, so every tool step works on simulated data: a planar 3-DoF arm
  (links 0.30/0.26/0.12 m), a patient phantom with a curved skin surface and
  internal structures, and a pinhole-camera model of the operator's head.
- **2D world.** The robot and the ultrasound plane live in one vertical plane
  (x, z, tilt), a simplification of a 6/7-DoF robot.
- **No model steps.** All actors are `human` or `tool_n`, so no model is called.
  `server/model.mjs` holds the swappable `callModel` wrapper around
  `claude -p --output-format json` (with `CLAUDECODE` removed); I checked that it
  works, but nothing calls it.

## Representations (data formats)

| Identifier | Choice |
| --- | --- |
| robot_pose | `{tip:{x,z,theta}, q:[3]}` in metres and radians; theta = tilt from straight down |
| ultrasound_image | 128×160 grayscale `ImageData`, 4.5 cm wide × 7 cm deep linear-array image, drawn at 400×500 on the monitor |
| joint_torques | `[τ1,τ2,τ3]` N·m = Jᵀ·(fx,fz,0) + Gaussian noise σ = 0.15 N·m; gravity assumed compensated |
| hand_motion | accumulated `{dx,dz,dtheta}` since the last tick, from mouse drag on a hand pad (1 px = 1 mm), wheel or Q/E for tilt, and the arrow keys |
| control_mode | `coarse` (1:1), `fine` (0.3×), `clutch` (0×, the robot holds while the hand moves); buttons, keys 1/2/3, hold Space to clutch |
| dummy_probe_pose | `{x,z,theta}` in the operator frame, clamped to the operator workspace |
| robot_command | `{seq, t, target:{x,z,theta}, mode, stiffness}`; registration is the identity; stiffness 1500 N/m |
| target_force | slider 2–20 N, default 10 N |
| force_1 | `{fx,fz,m,axial}` from solving Jᵀw = τ; `axial` = the force along the probe axis |
| force_2 | first-order low-pass of `axial`, 4 Hz cutoff |
| force_deviation | `force_2 − target_force` |
| screen_markers | four ArUco-like 6×6 fiducials on the monitor corners; "detection" = projecting their centres into the headset image plus ±0.3 px jitter; a marker counts only if fully in view |
| head_pose | `{x,y,z,yaw,pitch}` from sliders, plus an optional small sinusoidal "natural sway" (default on) so that anchoring is visible |
| placement | `probe` (beside the robot's probe in the remote camera view), `image` (beside the ultrasound image), `head` (head-locked, right side of the view) |
| visual_anchor | `{x,y,scale,axis,placement,tracked}` in headset pixels; computed from a 4-point homography from the detected markers; falls back to head-locked with `tracked:false` (shown dimmed, with a warning) if a marker is lost |
| bar | vertical bar from 0 to max force, green tolerance band (±1.5 N) around the target, white target line, colour green/amber (low)/red (high), numeric readout |
| arrow | points along the probe axis on screen ("press") when the force is too low, against it ("ease off") when too high, a green ring ("hold") inside the band; length grows linearly up to 10 N beyond the band |
| vibration_pattern | `{kind,carrierHz,pulseHz,amplitude}`: none inside the band or without contact; too low → 150 Hz carrier pulsed at 2–8 Hz (faster = further off); too high → continuous 250 Hz, amplitude rises with the excess |
| drive_signal | carrier × envelope sent to a WebAudio oscillator and gain node (the audio output stands in for the actuator amplifier); also plotted as a scrolling envelope |
| wrist_vibration | the amplitude that was driven; shown as a shaking wrist icon; also `navigator.vibrate` on devices that support it, once the actuator is connected |
| max_force | slider 8–40 N, default 25 N |
| force_limit_check | `ok` / `exceeded`, evaluated on the **raw** force_1 (as the design specifies force_1, not force_2) |
| robot_pose_2 | the probe is pulled back 2 cm along its axis at once; a latch then keeps it from going deeper until the operator's command rises above the retracted height |

## Physics and control

- Tissue is a linear spring (800 N/m) along the skin normal, with vertical penetration measured at the tip x.
- The robot is impedance-controlled: its target is the balance point between the robot's spring and the tissue's spring, reached with a first-order lag (80 ms) and speed limits (0.4 m/s, 2 rad/s).
- Ultrasound simulation: speckle is fixed to tissue coordinates (so it moves with the probe), with skin/fat layers, a liver, vessels, a kidney with a cyst, and ribs that cast acoustic shadows. Brightness falls with depth. Coupling depends on contact force (0 below about 0.3 N, full above about 5 N) and on tilt relative to the skin normal.

## Triggers and orchestration

- The design gives no triggers. All seven processes run every animation frame
  in the order P1 → P2 → P7 → P3 → P4/P5 → P6. The ultrasound image is
  re-rendered every second frame.
- The P1 loop (ending back in its first state) is the frame loop itself.
- P4, P5 and P6 are separate processes, so each has an on/off checkbox; all are
  on by default. When the bar and arrow are both on they share the anchor, with
  the arrow offset beside the bar.
- Browsers block audio until the user does something, so the wrist actuator has
  a "Connect" button. This is a browser requirement, not a design step.

## Layout and styling

- Dark GitHub-like theme. On the left, a 960×600 "headset view" scaled to fit:
  a simple room (wall, desk), the monitor drawn in perspective with CSS
  `matrix3d` from the same homography maths, the monitor content (remote robot
  camera view and ultrasound image), cyan boxes for detected markers, and an
  overlay canvas for the bar and arrow.
- On the right, panels for: hand pad and mode, force sliders with a 10 s plot of
  force_1 and force_2 (plus target band and max line), feedback placement and
  toggles with the wrist indicator and drive-signal plot, head pose sliders, and
  robot telemetry (torque bars, live robot_command JSON, safety state).
- Status chips in the header: contact/coupling, force limit, markers.

## Libraries and stack

- No runtime dependencies: Node `http` static server, vanilla ES modules,
  Canvas 2D, CSS 3D transforms, WebAudio.
- Type-checked with `tsc` (`checkJs`, strict) through JSDoc types. Tests use
  `node --test` (9 tests covering every tool step).

## Verification

- `npm test`: 9/9 pass. `npm run typecheck`: clean.
- I drove the app in headless Chromium (Playwright): drag to contact → force
  settles at about 10 N in the band; fine mode and lift → amber bar, "press"
  arrow, pulsed vibration pattern; placement "Beside image" moves the anchor;
  pushing past 25 N → retract (count 1) and latch; yaw 20° with head-locked
  placement works. No console errors. I did not hear the audio output in the
  headless run, so it has not been checked by ear.

## Did the design remind me of a published system?

Yes, in general. The combination of a teleoperated ultrasound robot, a
tracked dummy probe as the input device, force estimated from joint torques, AR
visual force feedback (bar/arrow) anchored with markers on the screen, and
vibrotactile wrist feedback matches research on **teleoperated robotic
ultrasound with multimodal (visual + vibrotactile) force feedback**. That work
typically uses a collaborative arm with joint-torque sensing (e.g. a Franka
Panda or KUKA LBR iiwa), a mixed-reality headset such as HoloLens for the
visual cues, and a vibrotactile wristband. I cannot name one specific paper with
confidence, so I did not model my choices on a particular publication.

Choices that came from this general domain knowledge rather than from the design:

- Reading `dummy_probe_pose` as a hand-held mock probe whose pose is tracked, and `head_pose` + `screen_markers` as AR-headset registration to the monitor via fiducials (ArUco-like) and a homography.
- Estimating force from joint torques with the Jacobian transpose (τ = Jᵀw).
- Typical diagnostic-ultrasound contact forces: target 10 N, limit 25 N.
- An impedance-controlled robot with a safety retract along the probe axis.
- Coarse/fine/clutch as the meaning of `control_mode` (common in teleoperation).
- Driving the vibrotactile actuator with an audio-band signal (150–250 Hz carrier, near the skin's peak vibrotactile sensitivity), which is why `drive_signal` being `audio` made sense.
- Ultrasound image effects: coupling that depends on force, acoustic shadows under ribs, speckle.
- Placement options (on the probe, beside the image, head-locked) as typical AR placement choices.
