# NOTES — decisions the design did not determine

The design (`design.json`) fixes 12 processes, their representations and actors, and one-line descriptions. Everything below was my choice.

## Model provider
- **The design contains no `[model …]` transformation.** All steps are done by a human, by `tool_1` (the toolkit), or by `tool_2` (a speech recognition library). The brief said to implement every model step with the Claude Code CLI behind one function. There are zero such steps, so I added **no LLM calls and no backend**; adding one would have meant inventing steps that are not in the design. Everything runs client-side.

## Stack and libraries
- Vite 6 + TypeScript, three.js 0.187 (rendering, WebXR via `VRButton`, `XRHandModelFactory` with the asset-free `boxes` profile, `OrbitControls`, `TransformControls`, `EffectComposer` + `BokehPass` for depth of field). No UI framework: plain DOM with a small `h()` helper (`src/ui/dom.ts`).
- tool_2 = the browser **Web Speech API** (`SpeechRecognition`, en-US, push-to-talk). Where it is unavailable, a text field produces the same `spoken_command`.
- Tests: vitest (21 unit tests on the deterministic tool_1 logic).
- `@vitejs/plugin-basic-ssl` for `npm run dev:https`, because headsets need HTTPS for WebXR.

## Scene content (the design only says "virtual 3D environment and its objects")
- One shared scene with three zones. A **meeting** area: round table and four seated participants (Alice, Bob, Chen, Dana) for process 6. A **sports court**: two red and two blue players passing a ball, with collisions, for process 7. A central area with props (red crate, blue sphere, golden statue, tree, lamp) and a patrolling robot.
- The meeting and the game are **simulated**. Microphone levels come from a turn-taking model with speech-like fluctuation and occasional silences or interjections. Optionally the real microphone (RMS of an `AnalyserNode`) replaces one participant.
- `object_events`: `move` (5 Hz, magnitude = speed), `collision`, `throw`, `catch`, `sound`, with magnitudes I chose.
- "Networked objects" (process 11): other browser tabs of the app, connected over `BroadcastChannel`, appear as remote-operator avatars. There is no real multi-user server.

## Camera model (`camera` record fields)
- Position, yaw/pitch/roll (YXZ), vertical FOV, zoom (effective FOV = fov/zoom), focus distance, aperture, target id, target source, target-change time, stabilization, smoothing, and axis locks (x, y, z, yaw, pitch, roll; roll locked by default as a horizon lock).
- **Stabilization** = exponential low-pass filter on the input pose. **Smoothing** = a second, slower easing of the camera toward the stabilized pose. Both are frame-rate independent.
- **Targeting is shared**: processes 3, 4, 6 and 7 set `targetId`, and the camera then keeps aiming at the object every frame and pulls focus to it (tracking stays separate from movement, as the description says). A manual rotation releases the target.
- Five default cameras (Main, Meeting, Court E, Court W, Overhead). The calibration adds a sixth (MR).

## Rendering and layout
- One offscreen WebGL renderer draws every virtual camera and copies the result into 2D canvases: Preview (operated camera = `view`), Program (`producer_view`), and strip thumbnails (refreshed round-robin, 2 per frame).
- Layout: the operator's 3D view on the left with a mode toolbar and a camera strip below; Preview and Program side by side on the right above tabbed control cards. Each card carries a `P#` badge naming its design process. A Log tab lists each transformation as it fires.
- Broadcast conventions: red = Program, blue = operated/Preview, tally lights on the 3D camera gizmos, Cut/Fade transitions (fade is a true crossfade of both cameras).
- Operator-only helpers (gizmos, labels, track line, reticles, trails) are on three.js layer 1, so virtual cameras never film them.
- In VR there is a handheld monitor on the left controller that shows Preview and Program.

## Interaction details per process
1. Desktop: focus the Preview and use W/S/A/D, E/Q, arrows, `,`/`.` for roll, Z/X for zoom; mouse drag pans and tilts; wheel zooms; sliders. "Move camera" mode adds a TransformControls gizmo (G = move, R = rotate). VR: hold the right grip to carry the camera; the right stick zooms (y) and changes FOV (x).
2. Gaze = HMD forward ray in VR, and the **mouse pointer** on the desktop. Focus pulls over a configurable time (default 0.35 s). Enabling it raises the aperture to 4 so the effect is visible.
3. Desktop gesture = Shift-drag (or Frame mode) to draw a rectangle. VR hands: both thumb–index pairs spread more than 6 cm, hands more than 15 cm apart, held still (under 2.5 cm of motion) for 0.6 s; the gesture re-arms after a pinch. VR controllers: both triggers together, which use the controller positions as frame corners. Selection = objects whose aim point projects inside the frame. Framing method: "dolly" (move the camera to fit the bounding sphere, viewed from the operator's direction, slightly from above) or "zoom" (aim and zoom from the current position). One object → it becomes the tracked target; several → aim at the group's center.
4. Push-to-talk: the button, the **V** key, or the left **X** button in VR. The command grammar is verbs (target/track/follow/look at/… → target; focus; frame/zoom on/close-up; release/stop tracking) plus a fuzzy match against object names and aliases (Levenshtein-tolerant, so "chin" matches "Chen"). The command acts on the operated camera.
5. Desktop: click surfaces in Draw-track mode; each point sits 1.5 m above the surface (adjustable). VR: right trigger drops a point at the controller. The path is a centripetal Catmull-Rom curve sampled by arc length. Settings: duration, ease-in/out smoothing, orientation (along the path, keep target, fixed), loop.
6. Threshold slider (default 0.3), a 0.4 s hold before switching speakers, and a 1.5 s release after silence. The loudest participant above threshold wins. Default camera: Cam 2 · Meeting.
7. Heat = sum of event magnitude × weight (move 0.25, collision 1.2, throw 1, catch 1, sound 0.8), decaying with a 2 s half-life. The hot object has 1.2× hysteresis. All selected activity cameras target the hot object. With "auto-cut" on, the Program switches to the activity camera closest to it, after at least 2.5 s on the current shot.
8. Click a strip card or a gizmo in the 3D view; gaze-dwell 1.5 s on a gizmo, with a progress ring in 3D and a bar on the card. In VR, the right trigger takes the camera that the controller ray points at.
9. Rules: round-robin, proximity (to the hot object, else the active speaker, else the operated camera's target, else the gaze target), most recent target change, and heat of the camera's target. Min shot 3 s, max shot 8 s (when the shot is overdue the switcher cycles round-robin), fade 0.8 s. Each camera can be included or excluded as a candidate.
10. Records the Program canvas (Preview is selectable) at 30 fps. MIME preference: MP4/H.264, then WebM. "Automatic" recording (optional checkbox) runs during track runs and while automatic switching is on. Recordings are listed with in-app playback and a download link. Empty recordings are discarded.
11. Samples world transforms of dynamic and networked objects at 30 Hz. Replay freezes the live simulation and drives the objects from the traces (lerp/slerp), with a timeline, play/pause, speed, and motion trails. Replay is visible in the desktop view, through every virtual camera, and in VR. Export/import as JSON (`object_traces/v1`).
12. Webcam via `getUserMedia`, or a still photo as fallback. The image is shown and composited with a 16:9 "cover" crop. Calibration: click a feature on the image, then the same feature in the 3D view (Calibrate mode); repeat for three pairs. The solver estimates the 6-DoF pose by Levenberg–Marquardt on reprojection error, with 72 starting poses around the points, assuming a **user-set webcam vertical FOV** (default 45°), because three points cannot also determine FOV. The aligned camera becomes "Cam MR". It renders the scene objects (environment hidden, transparent background) over the webcam image, and it becomes the operated camera, so the composite appears in Preview and can be put on Program.

## Data formats
- All representation types are in `src/types.ts`.
- Traces are JSON `{format, sampleRate, frames:[{t, objects:{id:[px,py,pz,qx,qy,qz,qw]}}]}`. Recordings are Blobs (MP4 or WebM).
- No persistence across reloads.

## Model prompts
- None (no model steps; see above).

## Verification
- `npm run typecheck`, `npm test` (21 passing) and `npm run build` pass.
- A headless Chromium walkthrough (Playwright, software GL, fake media devices) reached every transformation of all 12 processes. Results:
  - P1: keyboard moved the camera.
  - P2: gaze focus enabled.
  - P3: a Shift-drag frame selected 5–7 objects and moved the camera.
  - P4: the typed command "look at Bob" targeted Bob.
  - P5: the track ran.
  - P6: Alice was detected as the active speaker.
  - P7: the hot object was a player, the cameras retargeted, and the program cut.
  - P8: a click and a 1.5 s gaze dwell both switched the program.
  - P9: the heat rule switched the program.
  - P10: an MP4 was recorded and played back in-app.
  - P11: traces were recorded and replayed.
  - P12: three-point calibration converged with ~0 RMS error, and the composite rendered.
- Not verified on hardware: WebXR controllers, hand-gesture detection, and real speech recognition. The code paths exist, but there was no headset or microphone in this environment.

## Did the design remind me of a specific published system?
It reminded me of a *genre* rather than one paper I can name with confidence. Its signature combination is a WebXR toolkit for live virtual camera operation with hand-gesture viewfinding, voice targeting, active-speaker and "heat"-based activity targeting, multicamera producer switching, MP4 and 3D recording, and webcam MR calibration. That reads like an academic virtual-cinematography/VR-livestreaming toolkit (CHI/UIST/VR-conference style), but I cannot identify the exact paper or name. I did not look it up.

Choices that came from general domain knowledge rather than from the design:
- **Broadcast vision-mixer conventions**: Preview/Program monitors, red/blue tally lights, Cut vs Fade, min/max shot duration semantics.
- **Mixed-reality capture tools** such as LIV-style VR mixed-reality capture: compositing virtual content over a webcam with the virtual environment hidden. I used a reprojection (PnP-style) solver from computer vision rather than any tool's specific calibration procedure.
- **Video-conferencing active-speaker switching**: hold and release timers that prevent flicker.
- **Social-VR networking**: avatars of other operators as networked objects, here simulated across tabs.
- The "director's frame" two-handed **viewfinder gesture** is a film-making convention. The design names it; the detection thresholds are mine.
