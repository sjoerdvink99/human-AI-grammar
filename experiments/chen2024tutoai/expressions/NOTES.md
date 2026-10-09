# NOTES: decisions the design did not determine

The design gives only four expressions. It has no name beyond "System X", no goal, no descriptions, no representation
descriptions, no references and no images. Everything below is my choice.

## Interpretation of the domain
- **What the system is for.** I read `video_1 + transcript_1 → steps, thumbnails, objects, object regions, step–object links,
  dependency graph → tutorial` as a tool that turns **how-to / instructional videos into illustrated step-by-step tutorials**.
- **"objects".** Physical things the viewer needs or handles: tools, materials, ingredients, parts. The tutorial shows them as a
  "You will need" list with a cropped image of each.
- **"dependencies".** A graph over **steps**: step B depends on step A when B continues work on an object A last used.
  Edges carry the shared object ids.
- **"tutorial_1 (multimodal)".** A single self-contained HTML page with images embedded as data URIs. It contains a materials
  grid of cropped object images, an SVG graph of the step order, and step sections with thumbnail, description, objects
  used, "After step N" links and video time range.

## Model steps and prompts
- **Provider.** Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset), behind `callModel()` in
  `server/model.ts`. It runs in the OS temp directory so no project files enter the context. Per-role models can be set
  with `MODEL_1/2/3`.
- **model_1 (text).** One system prompt shared by its two operations, with a separate prompt for each.
  - *extract steps*: the transcript with `[start-end]` times plus the video duration. It asks for 3–12 imperative steps with
    title (≤8 words), 1–3 sentence description, start and end. Intros and outros are skipped unless they contain an action.
    Output is `{"steps":[…]}`.
  - *extract objects*: concrete things likely visible on screen, with short canonical names and a note. Output is
    `{"objects":[{name,note}]}`.
  - The design gives model_1 `video_1` as input too. Only the duration is passed, not frames, so model_1 stays a text model
    and the visual roles stay with model_2 and model_3.
- **model_2 (vision, select).** One call per step, up to 4 in parallel. It gets up to 6 frames sampled from the step's time
  range (or the 3 nearest frames if the range is short) as file paths it reads with the Read tool. It returns up to 3
  ranked `frameIds` and a reason. The reason appears as a tooltip on the model's first pick.
- **model_3 (vision, extract).** One call for all objects. It gets 16 frames spread evenly over the video and the object list,
  each with the transcript times where it is mentioned. It returns `{"detections":[{objectId, frameId, box}]}`, at most 2
  per object, with boxes normalised to 0–1.
- **Validation.** Every model answer is parsed from JSON, including inside fences or prose, and checked in code. Times are
  clamped to the video. Ids must come from the offered set. Boxes are clamped, sorted, and dropped below 1% size, and
  0–1000 values are rescaled. Names are de-duplicated. A failed check triggers one retry that quotes the error.
- **Generative (`~`) handling.** Live status per process, polled every 2 s. Each generative process has a Regenerate / Retry
  button with a confirmation, and process 3 reruns automatically afterwards. The editor stays locked (read-only) until
  process 3 finishes, so humans review before anything is committed to the tutorial.
- I did not add `~` to model_2/model_3 and did not add extra model steps. A step a human adds has no model thumbnail
  candidates. The human picks from all frames in its time range instead.

## Data formats
- **Transcript input.** SRT, WebVTT, `[mm:ss] text` lines, or plain text. Plain text is split into sentences and spread over
  the video duration by length.
- **Video frames.** There is no ffmpeg, so the browser samples up to 60 JPEG frames (≤640 px wide, at least 1 s apart) with
  `<video>` + `<canvas>` and uploads them with the video.
- **Versions.** Every versioned identifier is stored separately (`steps_1`/`steps_2`, `dependencies_1/2/3`, …). Earlier
  versions are kept, which enables "Reset" to the model draft. `current()` resolves the latest version.
- **Persistence.** One JSON file per project in `data/projects/<id>/project.json`, with `video.*` and `frames/` beside it.
  Edits auto-save (debounced 500 ms PATCH). Only the human-owned fields can be written.
- **tool_1 match.** An object matches a step if its normalised, singularised name (or its head noun, for multi-word names)
  appears in the step's title, description, or the transcript spoken during the step.
- **tool_2 compose.** Links each step to the latest earlier step that used the same object, and merges edges.
  "Recompose" replaces the human-edited `dependencies_3`, with a confirmation.
- **Cycles.** Edges that would create a cycle are rejected in the graph editor.

## Triggers and flow
- Creating a project starts processes 1 and 2 in parallel. Process 3 runs when both succeed. Process 4 is the editor.
- When only process 2 is regenerated, process 3 matches against the human-edited steps (`steps_2`) if they exist.
  Regenerating a process resets the human edits to its outputs and the dependency graph, after a confirmation.

## Layout, styling and interaction
- **Stack.** Express 5 + TypeScript (run with tsx), React 19 + Vite. No UI or graph libraries: plain CSS and a hand-rolled
  SVG layered layout (column = longest path, rows = video order). Hash routing (`#/p/<id>`).
- **Home.** An upload card (title, video file, transcript file or paste) and a list of earlier projects.
- **Editor.** A status bar for the three automatic processes, then three columns. Left: video player plus a clickable
  transcript that highlights the current segment. Middle: step cards (title, thumbnail, description, start/end with "now"
  buttons that use the player time, a strip of thumbnail candidates with an "All" toggle, object chips). Right: object cards
  (cropped image, used-in-steps toggles, image strip with an "All frames" toggle, region editor). The dependency graph is
  full width below.
- **Region editor.** Drag on the frame to draw a new box, drag inside it to move, drag the corner handle to resize. Outside
  the box is dimmed.
- **Graph editor.** Click a step and then another to add an edge (dashed amber = manual). Hover an edge to see its objects,
  click it to remove.
- **Preview / Export.** Preview renders `tutorial_1` in an iframe. Export downloads it as `<title>.html`.
- **Look.** Neutral grey background, white cards, one blue accent (#3b6fd8), system font.

## Verification
- `npm run build`, `npm run typecheck` and `npm test` (7 unit tests) pass.
- `e2e/walkthrough.mjs` ran against the real CLI with a synthetic 36 s sandwich video. Processes 1–3 finished in about
  30 s. It returned 4 steps and 4 objects, 8 boxes that sit on the drawn objects, and 3 dependencies. Every process 4
  transformation wrote its state (`steps_2`, `thumbnails_1`, `objects_2`, `step_objects_2`, `object_images_1`,
  `object_regions_2`, `dependencies_2`, `dependencies_3`), and the tutorial rendered. Regenerating process 2 through the
  API also re-triggered process 3.

## Did the design remind me of a published system?
Yes, loosely. A how-to video turned into steps, a tutorial of steps with thumbnails, objects found in frames, and a
dependency graph reminded me of HCI research on **instructional video → step-by-step tutorial** tools. Examples are
work on extracting steps and objects from how-to videos (e.g. systems that build object-centric or dependency-aware
step lists from cooking or DIY videos), Chi et al.'s MixT and DemoCut, and Truong et al.'s work on automatic
generation of two-level hierarchical tutorials from instructional makeup videos. I do not recall a specific paper whose
pipeline matches this one exactly: model_1 extracting steps and objects, model_2 selecting thumbnails, model_3 locating
objects, then a match tool and a compose tool. I did not look anything up.

Choices that came from that general background rather than from the design:
- reading the domain as how-to video → step-by-step tutorial at all, and "objects" as tools and materials;
- reading `dependencies` as a step graph induced by shared objects (object-centric step dependency);
- the "You will need" materials list with cropped object images, and "After step N" notes in the exported tutorial;
- keeping step time ranges and linking steps back to video timestamps.
