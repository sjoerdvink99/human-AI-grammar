# NOTES — decisions the design did not determine

The design gives only 12 expressions. It has no goal, no system or process descriptions, no representation
descriptions, no references and no images. So everything below the level of "which representations and steps exist"
was my choice.

## Overall interpretation
- **Domain.** I read "scene (spatial) + camera (record) → view (visual)" with gaze, viewfinder gestures, voice, camera
  paths, active speakers, multi-camera producers, recording, traces and webcam alignment as **virtual cinematography /
  camera direction inside a shared 3D (VR-like) scene**. The app is a "virtual camera studio".
- **Content of `scene_1`.** A simulated 20×20 m room with three people (Alice, Bob, Carol) who wander, wave and
  talk in turns, plus a table, a bouncing ball, a plant, a lamp, and four coloured floor markers (used for calibration).
  `scene_1` keeps its version because the scene's content is never edited. Its built-in motion is simulation.
- **No model steps.** Every step is `human` or `tool`, so there is no LLM call anywhere. The brief said to route model
  steps through `claude -p`, but with no model steps that path is never needed, so I wrote no backend and no provider
  function. `tool_2 translate` (audio → language) is speech-to-text. I used the browser Web Speech API for it and
  added a typed fallback.
- **How processes fit together.** There are 12 modes (tabs) in one page, grouped as Single camera (P1–P6),
  Multi-camera (P7–P9) and Capture (P10–P12). They all share the same live scene. P1–P6 share **one** virtual camera:
  camera_2…camera_7 are versions of the same `CameraStore`. Each committed change is stored with the process that
  made it, and the user can click any version to revert to it.
- **P10 continues from P1** (`view_1`). The Record tab shows the manual controls of P1 next to the recorder, so the
  recording is of the manually operated view_1.
- **Shared multi-camera state.** `cameras_1*` is four fixed rigs (North, East, South, Crane). `cameras_2*` is the same
  rigs re-aimed by P7, and only while P7 is active. `active_camera` (P7, P9) and `camera_choice` (P8) are one shared
  "on-air" index, so switching tabs keeps what is on air.

## Representation formats
- `CameraRecord {position, target, fov (vertical °), roll °}`.
- `manual_controls {pan, tilt, roll, dolly, truck, pedestal, fov}`: offsets from an "anchored" camera, with zoom
  given as an absolute fov.
- `gaze_target {point, objectId|null}`.
- `viewfinder_gesture`: a screen rectangle. `gesture_targets {objectIds, center, radius, direction}`.
- `voice_target {targets[], shot: close|medium|wide, angle: eye|high|low|top, side: front|back|left|right, matched}`.
- `camera_path {waypoints[], lookAt, duration, fov, loop}`.
- `microphone_levels`: a 0–1 level per person. `active_speaker {personId, since}`.
- `object_events {objectId, type, weight, t}`. `heat_values`: a decaying sum per object.
  `hot_object {objectId, heat}`.
- `producer_rules {strategy: most-visible|frontal|cycle|random, subject, minShot, maxShot, avoidJumpCuts}`.
- `recording`: WebM blobs (one per take), downloadable. `playback`: a `<video>` element.
- `object_traces`: one polyline per object `{t, x, z}` with path length, taken from a 10 Hz position log (5 minutes kept).
- `calibration`: 4 image points for markers A–D. `aligned_camera {position, quaternion, fov, reprojectionError}`.

## Algorithms (tool steps)
- **Manual (P1):** yaw/pitch offsets around the anchored view direction. Dolly is along the horizontal forward
  direction, truck is sideways, pedestal is vertical. Every slider release or key release commits a version.
- **Gaze (P2):** the mouse pointer stands in for gaze, since there is no eye tracker. Resting it for a dwell time
  (default 600 ms), or clicking, raycasts the scene. The camera keeps its position and smoothly pans/tilts toward the
  point. When the point is on an object, the camera optionally keeps following it.
- **Viewfinder (P3):** objects whose bounding-sphere centre projects inside the dragged rectangle are selected. The
  camera looks along the director's ray through the rectangle centre and fits their bounding sphere. An empty
  rectangle frames the floor area under it instead.
- **Voice (P4):** a regex/keyword parser for subjects (names, aliases, "everyone"), shot size, angle and side. A
  follow-up command without a subject reuses the previous targets. Shots use a framing heuristic (`shotFor`): close
  frames the head, medium frames from the waist up, wide frames the whole body, with a slight 3/4 front angle. An
  optional setting keeps tracking the subject.
- **Path (P5):** clicking the floor adds waypoints at a chosen height. Playback follows a centripetal Catmull–Rom
  spline and looks at the scene centre, an object, or along the path.
- **Active speaker (P6):** levels are exponentially smoothed. The loudest person above a threshold wins, with a
  minimum hold time (hysteresis). A speaker change is a hard cut, after which the camera follows smoothly. Speech is
  simulated by random turn-taking. "X talks" buttons force a speaker, and the user can optionally map their real
  microphone onto one person.
- **Heat (P7):** event weights are kick 3, wave 2, speech 1.5, walk 1, bounce 1 + speed, and lamp flicker 3 (from a
  button). Heat decays with a half-life (default 3 s). The hot object only changes when a rival is 25 % hotter. Every
  rig pans/tilts/zooms onto it. The active camera is the rig with the best score (frontal to a person's face, a
  distance near 7 m, and a continuity bonus) after a minimum shot length.
- **Rules (P9):** min/max shot length, a strategy, and optional jump-cut avoidance (no cut between rigs whose views
  differ by less than 30°).
- **Recording (P10):** `canvas.captureStream(30)` feeding MediaRecorder (VP9/VP8 WebM).
- **Replay (P11):** a top-down 2D floor-plan canvas. It shows faint full traces, a bright trace up to the scrub time,
  and ghost discs at the scrub time. It has play/pause, a speed control and a time-window choice.
- **Mixed reality (P12):** the user clicks floor markers A–D. A DLT homography is decomposed with an assumed pinhole
  (adjustable fov, principal point at the image centre) and Gram–Schmidt orthonormalisation to recover the pose. The
  scene is rendered from that pose with the room hidden and a transparent background, then alpha-blended over the
  camera image. Without a webcam, a **synthetic test photo** (the scene rendered from a hidden random pose) lets the
  user check calibration against a known ground truth.

## UI / styling / interaction
- Dark "control room" theme in system fonts. The top bar holds grouped tabs, each labelled with its process number.
- On the left is the director's 3D scene view, with orbit controls and a per-mode hint. It shows the red virtual
  camera with its frustum, the rig bodies (red when on air), the gaze marker, the path line, the halo on the active
  speaker, and the webcam pose.
- The right column (540 px) changes with the mode:
  - Single-camera modes show the camera view, its record, the version history and the mode's controls.
  - Multi-camera modes show the program output, a 2×2 monitor wall with an ON AIR tally, and the mode's controls.
- Left-drag orbits the scene, except in Gaze and Viewfinder, where the left button belongs to the mode and
  right-drag orbits instead.
- Camera moves are smoothed. A version is committed when the camera arrives at its goal. Speaker cuts commit
  immediately.
- Rendering uses one offscreen WebGL renderer, whose output is copied into the 2D canvas of each view. This avoids
  exceeding the browser's limit on WebGL contexts.

## Libraries / stack
- Vite 5, TypeScript, three.js 0.170 (OrbitControls), and Vitest for unit tests of the tool steps (voice parsing,
  speaker selection, heat/cutting, traces, camera ops, pose recovery). There is no backend and no persistence:
  everything lives in memory.

## Did the design remind me of a published system?
Partly. The combination of a virtual camera in a shared 3D/VR scene with several control methods, automatic
active-speaker framing and multi-camera "producer" switching reminded me of research on **camera control for
capturing or livestreaming social-VR / virtual-production content**. That includes virtual-cinematography tools
where a director controls a camera through manual rigs, gaze, a viewfinder ("hands-as-frame") gesture or voice, and
event-driven auto-directors (as in the virtual-cinematography literature, e.g. He, Cohen & Salesin's "Virtual
Cinematographer", 1996, and later VR capture tools). I could not pin it to one specific paper with confidence, and I
did not look anything up.

Choices that came from that general knowledge rather than from the design:
- Cinematic shot vocabulary (close-up / medium / wide, high / low / top-down angle, 3/4 front framing) for voice
  commands and speaker shots.
- Hysteresis / minimum-shot-length and jump-cut avoidance (the "30° rule") in the cutting logic, and the
  facing-the-subject camera score.
- Treating the viewfinder gesture as "frame with your hands from your own point of view".
- Using four known floor points and a homography to align a webcam with the virtual scene for mixed reality. This is
  the standard computer-vision approach rather than anything from a specific system.

Everything else (the scene content, heat weights, rule strategies, UI layout, tabs, styling) is my own invention.
