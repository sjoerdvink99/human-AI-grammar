# NOTES — decisions the design did not determine

The design fixes the six processes, their representations, the actor roles, and how the processes
connect. Everything below was my choice.

## Data source

- **No real headset.** The `sensor_stream` comes from a deterministic **headset simulator**
  (`server/src/sim/`). A scripted performer carries out a kitchen task. The simulator emits, per
  sample: a rendered camera frame (SVG rasterised to PNG with `@resvg/resvg-js`), a 24×14 ray-cast
  depth grid with world points, head pose (position/yaw/pitch), a gaze ray and its hit point, and an IMU
  reading. Running at 5 fps, it produces a camera image that a vision model can really look at. It
  adds no step to the grammar: it only stands in for the device that produces the representation.
- **Task:** "Brew a pour-over coffee" with 6 steps and 7 objects (mug, dripper, paper filter, coffee
  bag, spoon, kettle, plate). The objects are drawn as simple vector icons with no text, so the
  detector has to recognise them visually.
- **Error injection:** each simulated run picks one of `none`, `skip_filter`, `skip_coffee` or
  `order_stir`, which gives model_3 something to detect. The **simulator ground truth** (true step,
  action, error) is attached to samples and shown in the UI, clearly labelled. It is never sent to a
  model. I added it so developers can judge model errors. The design does not mention it.
- The performer restarts the task when it ends, so the live stream never stops.

## Models (all via the Claude Code CLI)

- One function, `callModel()` in `server/src/model/provider.ts`, spawns
  `claude -p … --output-format json --json-schema <schema> --model haiku --no-session-persistence --system-prompt …`
  with `CLAUDECODE` deleted from the environment. It reads `structured_output`, and falls back to the
  JSON found in `result`.
- Images reach the model through the CLI's `Read` tool: `--tools Read --allowedTools Read --add-dir <tmp>`.
  Frames are written to a temporary directory and the prompt lists their paths.
- The default model is **Haiku** because live cycles are latency-bound. It can be changed with `MODEL`.
- `MODEL_PROVIDER=mock` is a test-only stub. The app never uses it unless asked.
- **model_1 extract (object detection + localisation).** It is shown one frame. The schema limits
  labels to the task's object vocabulary (`enum`), and the server also drops unknown labels. Boxes are
  pixel `[x1,y1,x2,y2]`, normalised to `[x,y,w,h]` and clamped; confidences are clamped to 0..1.
  "Localisation" in 3D means taking the depth sample nearest the box centre (`localize`), which gives
  the `object_positions` used in process 6.
- **model_2 assign (video-language action recognition).** It is shown a 3-frame clip (t−1.2 s,
  t−0.6 s, t), the step list and model_1's detections. It returns up to 3 verb phrases, each cut to
  at most 6 words and lowercased, ranked by confidence. The vocabulary is open.
- **model_3 assign (HMM-like step + error).** It is text only. Its input is the step list, the
  previous belief over steps, the last 8 cycles of (step, actions, objects), and the new observation.
  The prompt describes "sticky", forward-by-one transitions. The output is a step index plus one
  confidence per step; the server renormalises the confidences to sum to 1 and clamps the index. The
  error flag and message are cut to 300 characters, and the reasoning text is shown in the dashboard.
  The history and prior reset when the simulated performer starts a new run.
- **Live scheduling:** the three-model chain runs back to back on the newest sample, one call after
  another. With Haiku a cycle takes about 15–25 s, so the dashboard shows each stage's latency and the
  age of the detections. Boxes from the last cycle are drawn dashed on the live frame, and the analysed
  frame is shown separately with solid boxes. The models run only while a browser is connected or a
  recording is active, to limit cost. I did not overlap cycles (pipelining), which would roughly double
  throughput.
- **Seeding:** `npm run seed` records one full run offline. The simulated clock waits for the models
  and runs a cycle every N simulated seconds. This gives denser model coverage than live recording.
  The 5 seeded sessions in `data/sessions/` were produced this way with the real CLI. One short
  session was recorded live during verification.

## Data formats and storage

- Shared TypeScript types in `shared/types.ts`, named after design identifiers.
- A session is stored as `data/sessions/<id>/session.json` (meta, task, samples, inferences),
  `meta.json`, and `frames/<t>.png`. Timestamps are milliseconds relative to the start of the
  recording.
- Session metadata used for the histograms: duration, frames, model cycles, mean object confidence,
  mean action confidence, errors flagged (count of rising edges of the error flag), and steps reached.
- **Live transport:** a WebSocket (`/ws/live`) carries JSON samples, inference results, model-stage
  events and recording status. Frames are served at `/api/live/frame/:t` from a 100-frame ring buffer.

## Layout and interaction

- Top bar with two modes: **Live monitoring** / **Offline analysis**. The hash (`#live`/`#offline`)
  keeps the mode across reloads.
- **Live:** three columns.
  - Camera with box and gaze overlays, the analysed frame, and model pipeline status.
  - Task steps with confidence bars and the current step highlighted, an error banner, the reasoning
    text, and action and object confidence bars.
  - Sensors: a depth map canvas, head pose and gaze readouts, a yaw-rate sparkline, a sparkline of
    step confidence over time, and the simulator ground truth.
  - Recording controls sit top right: Start → REC counter + optional name + Stop → a "Saved…" toast
    with "Open in offline analysis".
- **Offline:**
  - A collapsible session browser with 7 histograms. All sessions are drawn in grey and matching ones
    in blue. Each histogram has a d3 x-brush; the brushes combine with AND and the filtering happens
    on the server.
  - Below the histograms is a table of matching sessions; clicking a row loads that session.
  - Below that are two panels side by side: Temporal (left, wider) and Spatial (right).
- **Temporal view:** a video player with play/pause and a scrubber, and a predictions panel with the
  confidence threshold slider (default 0.5).
  - Timeline rows:
    - coverage: a tick per model cycle (red if a model call failed), plus a bar for the share of task
      objects detected above the threshold
    - predicted step: viridis colour, opacity set by confidence
    - simulator truth step
    - step-confidence line, with the threshold shown as a dashed line
    - errors: predicted ▲ and true ■
    - the top 8 actions
    - one row per object
  - Each cycle's output is drawn until the next cycle. Cells below the threshold turn grey, and boxes
    below the threshold are hidden.
  - "predictions at t" means the latest cycle at or before t: what the assistant believed at that
    moment.
- **Panoramic mosaic:**
  - Frames within ±2.4 s (every 400 ms) are placed around the centre frame. Each frame is offset by
    `tan(Δyaw)·f` horizontally and `tan(Δpitch)·f` vertically, using the recorded head pose (no image
    feature matching).
  - Older frames are drawn first and more transparent. Detection boxes of cycles in the window are
    redrawn at their offsets, and the current view is outlined with a dashed line.
  - Mosaics are composed on demand in a browser canvas and cached per timestamp.
- **Spatial view (three.js + OrbitControls):**
  - The point cloud is all depth world points, de-duplicated on a 3 cm voxel grid.
  - The gaze heatmap is gaze-hit counts on an 8 cm voxel grid, smoothed over neighbouring voxels.
    It is painted onto the point cloud with the inferno colour map; points with no gaze are dimmed.
  - Gaze points are coloured by time (cool colour map). Object positions are spheres in the label
    colour, with size and opacity set by confidence.
  - A white cone marks the performer's head and gaze direction at the shared timestamp.
  - Each layer can be toggled with a checkbox.
  - Clicking a gaze point (raycast, 2.5 cm threshold) shows the matched frame with boxes, the step,
    any error, and the top actions. A button jumps the temporal view to that time. The shared
    `timestamp` links the two views.
- **Colours:** Tableau-10 for object labels (stable order from the task's object list); orange for
  actions; viridis for steps; red for errors and the threshold.

## Libraries

Express, ws, @resvg/resvg-js, React 19 + Vite, d3, three, TypeScript, tsx, vitest. Playwright is a
dev dependency that I used only for screenshot-based verification.

## Verification done

- `npm run typecheck`, `npm test` (3 tests with the mock provider: output validation, record → store →
  filter → inspect, spatial compose/match) and `npm run build` all pass.
- I walked through all six processes in the running app with headless Chromium:
  - live dashboard with real CLI outputs
  - start/stop recording and opening the saved session
  - brushing a histogram (5 of 6 sessions matched)
  - loading a session, clicking the timeline, and the threshold greying
  - the panoramic toggle
  - clicking a gaze point in 3D, which showed the matched frame and predictions
  - No console errors.
- **Model behaviour seen:** Haiku names objects reliably, but its boxes are often offset from the
  objects. model_3 flagged the skipped-coffee error in the `skip_coffee` session, but it also raised
  some false alarms in error-free runs. These are real model outputs that the tool exposes. They are
  not bugs in the app.

## Did the design remind me of a published system?

Yes. It closely matches **ARGUS** (Castelo et al., "ARGUS: Visualization of AI-Assisted Task Guidance
in AR", IEEE VIS 2023 / TVCG 2024). ARGUS is a visual analytics system for the DARPA PTG perceptual task
guidance assistant on a HoloLens 2. It has an online mode with a live dashboard and recording, and an
offline mode with histogram-based session retrieval, a temporal view, a 3D spatial view with a gaze
heatmap, and a panoramic video mode. Its model chain is an object detector, a video-language action
recogniser, and an HMM-like reasoning module. I did not look it up; this is from memory.

Choices that came from that memory rather than from the design:

- **Cooking-style kitchen task with a step list.** ARGUS's sessions were recipe tasks. I picked a
  different recipe, pour-over coffee, but the domain choice was influenced by that memory.
- **Gaze heatmap painted onto the point cloud**, rather than shown as a separate volume or 2D map, and
  **gaze points coloured by time**. I remember ARGUS's spatial view looking roughly like this.
- **Timeline rows for objects, actions and steps under the video, with confidence as cell opacity.**
  The design lists the contents of the timeline; the specific layout follows what I remember.
- **A marker for the performer's current position in 3D, linked to the temporal view's timestamp.**
- **Naming the modes "Live/online" vs "Offline analysis"**, and putting histogram filters above a
  session list.

Choices that did not come from that knowledge:

- the simulator and its error injection
- the simulator ground-truth rows
- the model prompts and schemas
- the coverage row
- the pose-based mosaic method
- the dashed-versus-solid latency display
- the overall visual style

As far as I recall, ARGUS used real HoloLens streams and specific models (e.g. an open-vocabulary
detector and an egocentric video-language model). I did not reproduce those; all three model roles
here are Claude calls.
