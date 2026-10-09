# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Stack**: Node 20 + Express 4 backend and a Vite 5 + React 18 + TypeScript frontend, all in one package. There is no state library: a small external store (`useSyncExternalStore`) holds one field per design identifier.
- **Model provider**: the local Claude Code CLI behind `callModel()` (`server/model.js`). It uses `--output-format json` with `--json-schema`, reads `structured_output`, and falls back to regex-extracting JSON from `result`. It removes `CLAUDECODE` from the env. Tools are disabled for text calls; for vision calls only `Read` is allowed, plus `--add-dir` on a temp directory. Timeout is 240 s.
- **Persistence**: none on the server; everything lives in browser memory. Outputs can be exported as tutorial HTML, tutorial JSON, or "all components" JSON. The project cannot be re-imported.
- **Port**: 3101, because something else on this machine was already using 3001.
- **Sample content**: `scripts/make-sample.mjs` renders a synthetic 49 s "pancakes" video (emoji objects on coloured backgrounds, one background per scene, so there are real shot cuts) and a matching SRT. The **Load sample** button uses them.

## Substitutions for model actors
- **model_2 (shot boundary detection model)**: there is no neural shot detector offline (no torch or ffmpeg on the machine), so I used a classical one. It runs in the browser: frames are sampled every max(0.5 s, duration/300) at 64×36; a 64-bin RGB histogram is computed per frame; the half-L1 distance between consecutive histograms is compared with an adaptive threshold, `max(0.25, min(mean + 2.5·sd, 0.5))`. The "select" step takes the midpoint of each shot overlapping a step (up to 4, longest overlaps first). If there are fewer than 3, it pads with evenly spaced times inside the step.
- **model_3 (open-vocabulary object detection model)**: I used Claude vision through the same `callModel()`. Frames are written to a temp dir as JPEG, and the model is asked to Read them and return normalised boxes `{frame, object, found, x, y, w, h, score}`. These are validated: clamped to [0,1], percentages accepted, boxes under 1% discarded. Frames go 4 per call, with 3 calls running in parallel. The boxes are coarser than a real detector would produce.
- **Choice of object_frames (frames used for detection)**: the design doesn't say. For each object I take up to 3 frames at the midpoints of transcript segments that mention it (using the same string matcher as tool_1). If nothing mentions it, I use 3 evenly spaced frames. Times are snapped to 0.5 s so objects can share frames.
- **Video decoding**: done entirely client-side with a hidden `<video>` + `<canvas>` (`FrameGrabber`). Thumbnails are 640 px JPEG; detection frames are 768 px.

## Data formats
- **Transcript input**: SRT, WebVTT, JSON `[{start,end,text}]`, or `[m:ss] text` lines. Missing end times are filled from the next segment's start.
- **Step**: `{id, description, start, end}` in seconds. Validation drops empty descriptions, clamps times to the video duration, forces end > start (at least 0.5 s), and sorts by start.
- **Objects**: lowercase, de-duplicated noun phrases. Internally they are `{id, name}`, so renaming keeps the links and images.
- **Regions**: normalised `{x, y, w, h, score}` per object per frame.
- **Dependencies**: `{nodes, edges: {from, to, reason}}`. An edge A→B means "B depends on A".
- **Tutorial**: steps are numbered by start time, with thumbnail data URL, object ids, and `dependsOn` step numbers; objects have their crop and `usedIn`.

## Model prompts (model_1, one per operation)
- Steps: a system prompt describing the role, then the timestamped transcript, then "segment into procedural steps; one imperative sentence naming objects used; start/end seconds; skip greetings/outros; chronological, non-overlapping; typically 4–15 steps".
- Objects: "list ingredients, materials, tools, equipment physically used and visible; short lowercase noun phrases as named in the transcript; no abstract concepts or body parts; no duplicates".
- Detection: "you are an open-vocabulary object detector… tightest bounding box… found=false if not visible… most prominent instance".
- The video itself is not sent to model_1. Only the title and duration go with the transcript, because the design describes model_1 as a language model.

## Tools
- **tool_1 string matching**: tokenise and apply light plural stemming. An object matches when its full phrase appears in the step description. Otherwise its head noun counts as a match, unless another object with the same head noun matched by its full phrase.
- **tool_2 graph construction**: steps are processed in time order. For each object a step uses, I add an edge from the most recent earlier step that used it. If a step ends up with no incoming edge, I link it to the previous step (temporal order). In process 4 it runs again on `steps_2` + `step_objects_2` when the creator opens the Dependencies task. If the creator had already edited the graph and the recomputed one differs, a banner offers "Replace with recomputed graph" or "Keep my edits".
- **tool_3 translate**: `buildTutorial()` produces a typed tutorial record, which is rendered in the app and also exported as a self-contained HTML page. The page embeds the images and references the video by file name.

## Layout and interaction
- There are three phases in a top bar: Video & transcript, then AI extraction, then Review & complete.
- **Extraction screen**: a checklist of the 6 automatic transformations (spinner, progress bar, error text), plus a live preview of steps with candidate thumbnails and linked objects, and object chips with "found in N frames". **Regenerate steps** / **Regenerate objects** rerun process 1 or 2 and then process 3. This screen is the human-review point before anything is committed to process 4.
- **Review screen**: three columns. On the left is the task list (7 tasks in the design's order, with ✓ done or ↷ skipped). The middle holds the current task. On the right are the video player and a clickable transcript (clicking seeks).
- **Skip — keep AI defaults** resets that task's output to the AI version and moves on. **Done, next →** keeps the edits. Tasks can be visited in any order.
- **Default selections**: the default thumbnail is the middle candidate. The default object image is the frame with the highest detection score.
- **Steps task**: a textarea per step, number inputs for start/end, and "now" buttons that copy the player time. Each step has ▶ play-segment, revert, and delete, and collapsible transcript lines for the step's range. "+ Add step at player position" adds a step. Edited steps get an amber border.
- **Thumbnails task**: a gallery of candidates per step; click to choose. Clicking a timestamp seeks the player. "+ use current player frame" covers steps the creator added, which have no candidates. That button captures a new frame rather than choosing from `thumbnail_candidates_1`, a small extension of the design's select step.
- **Objects task**: an object × step checkbox matrix with editable names, delete, and add.
- **Object images task**: candidate frames per object with the detector box drawn on them (dashed when not found), the score, and the current crop preview. It also has a "use current player frame" button.
- **Crop task**: a list of objects; drag on the frame to draw a new box, which re-crops immediately; "Reset to detector box".
- **Dependencies task**: a left-to-right layered SVG DAG (longest-path layering). Click a node and then another to toggle an edge; click an edge to delete it. Edges that would create a cycle are rejected with a message. There is also a "Depends on…" checkbox table as an accessible alternative. Creator-added edges are amber.
- **Tutorial view**: a "What you need" object gallery (click an object to highlight the steps that use it), a dependency graph, and step cards with thumbnail, ▶ segment playback in the side player, "After step N" links, and object chips with their crops.
- **Styling**: hand-written CSS, a neutral slate palette, blue accent (#2563eb), and system font.

## Not done or limitations
- No streaming of model output; the UI shows spinners and progress instead.
- There is no auto-generated transcript: the design takes it as input.
- Project re-import and server persistence are not implemented.

## Did the design remind me of a published system?
Yes. The design strongly resembles research prototypes from HCI venues that turn how-to and cooking videos into structured, mixed-media tutorials with steps, required objects or ingredients, and step dependency graphs. The closest I can name with confidence is Truong et al.'s **"Automatic generation of two-level hierarchical tutorials from instructional makeup videos"** (CHI 2021). The step + object + dependency-graph combination with a creator-facing correction interface specifically reminds me of a CHI/UIST system for authoring mixed-media tutorials from videos, with a dependency graph of steps based on shared objects. I'm not confident of its exact name, and I did not look it up.

What came from that general knowledge rather than from the design:
- Making the tutorial view an **object gallery** ("What you need") above **step cards with thumbnails**, with step-segment video playback, follows the general look of such video-to-tutorial systems.
- Choosing transcript-mention times as the frames for object detection reflects a common pattern in this line of work (aligning narration with visuals). The design only says objects are located "in video frames".
- Most other choices follow directly from the design text: the guided task order, skippable tasks, the shared-object + temporal dependency rule, and string matching between object names and step descriptions. The temporal fallback edge (link to the previous step when no object is shared) is my own interpretation of "based on temporal order and objects shared".
