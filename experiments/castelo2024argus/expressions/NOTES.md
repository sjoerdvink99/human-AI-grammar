# NOTES — decisions the design did not determine

The design gives six process expressions and nothing else: no goal, no system or process
descriptions, no representation descriptions, no references, no images. Every item below
was my choice.

## Overall interpretation
- **What the system is**: a monitoring and debugging tool for the perception side of a
  task assistant. I read this from the identifiers alone (sensor_stream, object/action
  detections, task_state, gaze, world cloud, panoramas).
- **How processes connect**: P1 and P2 make up the **Live** page. P3 is the **Sessions**
  page. P4, P5 and P6 are three tabs (Temporal / Panorama / Spatial) of one session page.
  They share `session` and one playhead, so `video` and `frame` really are shared
  between the tabs.
- **Triggers**: the stream starts when the server starts. P1 runs as a continuous serial
  loop on the newest frame while the "Perception models" toggle is on; it is off by
  default so the CLI isn't called without consent. Record and Stop are buttons. P3's
  tool select runs again 200 ms after any filter change. P4's selects run on every
  playhead change. P5 composes when a mode is chosen, and the result is cached on disk.
  P6 composes when the tab opens.

## Sensor stream (no hardware available)
- **Simulator** (`server/simulator.ts`): a scripted 3D kitchen scene where the wearer makes
  tea in 6 steps of 24 s each, plus 8 s of looking around, looped. Frames are 640×360 SVG
  drawings turned into PNG with `sharp`, at 2 fps.
- **Multimodal contents** per sample: the RGB frame, head pose (position, yaw, pitch), an
  eye-gaze pixel plus a world-space ray, and about 260 noisy depth points with colour,
  taken from the visible scene geometry.
- Head yaw follows a smoothed gaze target, so the panoramas have real motion to stitch.
- Default `task_description`: "Make a cup of tea" with 6 numbered steps. You can edit it
  on the Live page.

## Data formats (`shared/types.ts`)
- `object_detections`: `{label, confidence 0–1, bbox [x,y,w,h] normalised, top-left origin}`,
  at most 20.
- `action_detections`: `{verb, noun, label = "verb noun", confidence}`, 1–3 candidates
  (schema max 5).
- `task_state`: `{currentStep (1-based, 0 = not started), stepText, completedSteps[],
  status ∈ not_started|in_progress|completed|error, error|null, confidence}`.
- One perception cycle = `PerceptionEntry`. It is tied to the frame it analysed and
  carries per-model latency and errors.
- `session`: a folder `data/sessions/<iso-id>/` holding `session.json` (frame metadata and
  perception entries), `depth.json`, `summary.json`, `frames/00000.png…` and cached
  `panoramas/<mode>/`.
- `session_filters`: text (name/task), from/to date, min/max duration, required object
  labels, required action labels, and with/without errors.
- `predictions` at a timestamp = the latest perception entry whose analysed frame is at or
  before that time (sample-and-hold). `frame` = the nearest recorded frame.
- `confidence_threshold` filters objects, actions and the task state. Default 0.5.
- `panorama_mode` ∈ {per task step (from task_state changes), 15 s windows, whole session}.
- `panoramic_mosaics`: equirectangular reprojection using the recorded head pose. Each
  frame is inverse-warped; at most about 60 frames per mosaic; later frames are drawn on
  top.
- `world_cloud`: the union of all depth samples, voxel-downsampled to 2 cm.
- `gaze_points`: each gaze ray intersected with the work surface plane.
- `object_positions`: the bottom-centre of each detection box, back-projected onto the
  work surface.
- `gaze_heatmap`: gaze counts on a 5 cm grid.
- `gaze_point` → `frame_2` match: matched by the gaze sample's timestamp.

## Model steps and prompts
- **Provider**: a single function, `server/model.ts#callModel`. It runs
  `claude -p … --output-format json --json-schema <schema> --system-prompt … --model haiku
  --tools Read --allowedTools Read --add-dir <frame dir> --no-session-persistence`, with
  `CLAUDECODE` removed from the environment.
- **Images**: passed as absolute file paths that the CLI opens with its Read tool. Stdin
  image blocks would need `stream-json` output, and the brief asked for
  `--output-format json`.
- **Model choice**: Haiku by default, for latency (about 5–7 s per call, about 18–25 s per
  three-model cycle). `MODEL`, `MODEL_1/2/3` override it per role.
- **Validation**: `structured_output` is validated with zod. If it is missing, the first
  JSON object in the text is used. Values are clamped to 0–1. `task_state` steps are
  clamped to the steps actually present in the task description, and `stepText` is
  replaced with the real step text. That enforcement happens where the representation is
  produced.
- **model_1 (extract)**: "open-vocabulary object detector in an egocentric task-assistance
  system". Input: the task text and the current frame. Output: short lowercase singular
  labels, hand included, at most 12.
- **model_2 (assign)**: "egocentric action recognition model". Input: a frame from about
  2 s earlier, the current frame, the task, and model_1's detections. Output: 1–3
  verb–noun pairs, or "idle hand".
- **model_3 (assign)**: "task-state reasoning model". Input: the task, the current frame,
  the current objects and actions, and the actions from the last 8 cycles (the
  action_detections collection over time). The previous task_state is **not** passed,
  because it is not in the design's input state.
- A failing model call is recorded in `errors` and the cycle carries on. Later models get
  empty inputs instead.
- `MODEL_PROVIDER=mock` exists only for the unit test of the P1 wiring.

## Layout, styling, interaction
- **Overall look**: dark visual-analytics theme, system font, one cyan accent for gaze and
  the playhead, red for recording. Label colours come from a hash of the label.
- **Live**: a toolbar (stream toggle, perception toggle, per-model stage pills, session
  name, Record/Stop). Large frame on the left with boxes and a gaze ring; boxes fade when
  they are more than 4 s old, and an "analysed frame" toggle is available. Right column:
  task description editor, step checklist with status badge and error text, actions and
  objects with confidence bars. Below the frame: a table of recent cycles with latencies.
  After Stop, a banner links to the new session.
- **Sessions**: filter sidebar (chips for objects and actions gathered from all sessions)
  and a results table; click a row to open it, plus a Delete button with confirmation.
- **Temporal**: video player (play/pause/scrub) on the left. On the right, the inspection
  frame with a confidence slider, by default drawn on the analysed frame so boxes line up.
  Below that, panels for task state, actions and objects. Underneath everything, a
  custom-SVG model timeline grouped into task state / actions / objects; bar opacity
  shows confidence; click or drag to set the time.
- **Panorama**: mode buttons; the current mosaic with the live field-of-view outline
  (yellow) and gaze (cyan) for the playhead; a shared playback bar; a thumbnail gallery
  where clicking jumps to that segment.
- **Spatial**: a three.js scene with OrbitControls and four layer toggles (cloud, gaze
  points plus scan path coloured by time, object estimates plus labelled centroids,
  heatmap tiles). A white cursor marks the gaze at the playhead. Clicking a gaze point
  shows the matched frame, task state and actions in a sidebar, with a link to the
  temporal view.
- Hash routing (`#/session/<id>/<tab>`) so views can be deep-linked.

## Libraries and stack
Node 20, TypeScript run with tsx, Express 5, SSE (no websocket library), React 19,
Vite 6, three.js, sharp, zod, vitest.

## Verification done
- `tsc` passes, all 11 vitest tests pass, and `vite build` succeeds.
- A real end-to-end run with the Claude CLI: recorded a 3:49 session with 9 perception
  cycles. The models reported steps 2–6, 11 object labels and 13 action labels.
- Every API step was exercised. Each view was screenshotted in headless Chromium with no
  console errors, including clicking a 3D gaze point and getting the matched frame.
- **Limitation**: the perception cadence (about 20 s per cycle with three serial CLI
  calls) is far slower than the stream, so predictions are sparse and held between
  cycles.

## Did the design remind me of a published system?
Yes. It strongly resembles **ARGUS** (Castelo et al., "ARGUS: Visualization of AI-Assisted
Task Guidance in AR", IEEE VIS 2023, NYU). As I remember it, ARGUS is a visual analytics
system for AR task assistants on a HoloLens 2. It has an online mode, with a live
dashboard of the perception and reasoning models' outputs and recording of sessions. It
also has an offline mode: a data manager with session filters; a temporal view combining
the video with a model-output timeline; a confidence filter; and a 3D spatial view of the
world point cloud with gaze and object positions. A panoramic mosaic summary of the video
was, I believe, part of it or of its follow-ups.

Choices that came from that memory rather than from the design:
- Interpreting `sensor_stream` as head-worn AR sensor data (egocentric RGB + eye gaze +
  head pose + depth/point cloud), and simulating it that way.
- Framing the task as a cooking recipe with numbered steps and the three models as
  object detector → action recognizer → step/error reasoner. (I deliberately used a tea
  recipe rather than the recipes I associate with that work.)
- The three-group timeline (objects / actions / task steps) with confidence encoded in
  the bars, and the confidence-threshold control on the frame inspection.
- In the spatial view, showing gaze as points over a world point cloud plus a gaze
  heatmap, and linking a 3D gaze point back to the video frame.
- Splitting the app into a live/online page and a session/offline page.

Everything else came from the expressions plus my own defaults. That includes the
simulator content, the panorama modes, the reprojection method, the filter fields, the
prompts, the storage format and the styling. I did not look the system up.
