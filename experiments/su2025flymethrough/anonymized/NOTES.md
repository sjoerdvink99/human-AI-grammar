# NOTES: decisions the design did not determine

The design gives only the five expressions and their connections. The name ("System X"), goal,
description, process descriptions, representation descriptions, references and images are
all empty. Everything below that goes beyond identifiers, roles, media, actors and operations
is my choice.

## Interpretation of the identifiers

| id | design type | my interpretation |
| --- | --- | --- |
| r1 | artifact visual | an input **video** of a static scene |
| r2* | artifact visual | **frames** sampled from the video (≤ 24, width 640) |
| r3 | artifact spatial | **camera intrinsics and per-frame poses** |
| r4 | artifact spatial | **sparse scene point cloud**, with colours and per-point observations |
| r5* | artifact visual | **keyframes** the user picks from r2 |
| r6* | label language | **object label names**, each with a colour |
| r7* | selection spatial | **prompts** per keyframe×label: positive and negative points plus an optional box |
| r8* | selection spatial | **key-frame masks** (polygons) |
| r9* | selection spatial | **seed masks**: the subset of r8 the user approves for 3D |
| r10* | selection spatial | **propagated masks** on the lifting frames |
| r11* | artifact spatial | **relative depth grids** (12×16, 0 = near … 1 = far) per frame |
| r12* | artifact spatial | **per-frame 3D points** for each mask, plus which r4 points fall inside it |
| r13* | artifact spatial | **fused per-object point clouds** |
| r14* | artifact spatial | **gravity-aligned oriented 3D bounding boxes** per label |
| r15 | artifact visual | the **3D scene view** of r4 with labelled boxes |
| r16* | artifact record | **object table rows**: label, centre, size, point count |
| r17 | selection record | the **selected object row** |
| r18 | artifact visual | the **focused view**: camera centred on the object, others dimmed |

Operation readings:
- tool_2 *execute* means running structure-from-motion.
- model_1 is a promptable segmenter. It is used three times: initial masks, the re-segment loop, and propagation to other frames.
- model_2 *translate* means monocular depth.
- tool_3 translate/execute/extract means back-projection, fusion with r4, and box fitting.
- tool_4 compose/modify means the 3D renderer and its focus behaviour.

## Data flow choices
- **r9 as a subset of r8.** In process 4, `[human select]` turns r8 into r9, so I read r9 as the user choosing which key masks to propagate. It is a checkbox per mask, and it is auto-ticked the first time a mask comes back without validation issues.
- **Process 3 loop.** Each re-segment creates a new version of the mask. Earlier versions are kept, up to 10, along with the prompts that produced them. **Revert** restores the previous version. The UI marks a mask as stale once its prompts have been edited.
- **Seed masks in propagation.** On a frame that already has a seed mask, the seed is carried forward unchanged and no model call is made, following the rule that the same identifier means unchanged information.
- **tool_3 uses only the state the design gives it.** It needs camera poses (r3), which the design consumes at `tool_3 translate`. So translate also records which r4 points are visible and which fall inside each mask. `tool_3 execute` then uses only r12 + r4: r4 points vote for a label when they lie inside its masks in ≥ 75 % of the frames that see them.
  - With ≥ 150 voted points, the box comes from the multi-view points alone.
  - With fewer, back-projected depth points are added, clipped to the voted extent when there are ≥ 20 voted points.
- **Scale and alignment of model_2 depth.** Relative depth is fit per frame to metric depth by least squares, `z = a·d + b`, against the r4 points that frame observes. There is a per-mask median correction when ≥ 5 sparse points fall in the mask.
- **World frame.** It is normalised in tool_2:
  - centre = median of the point cloud;
  - scale = median radius set to 1;
  - +Y up = the direction most orthogonal to all camera right-vectors, which assumes no camera roll. If the camera barely rotates, it falls back to the mean camera up.
  
  Boxes are gravity-aligned: yaw from PCA on the xz-plane, extents from 3rd–97th percentiles.
- **Lifting frames.** N evenly spaced registered frames (default 10, max 24) plus every seed keyframe.

## Model prompts (all in `server/models.py`)
- **One provider function.** `server/llm.py::call_model(system, prompt, images)` runs `claude -p <text> --output-format json --model $CLAUDE_MODEL --tools Read --allowedTools Read`, with `CLAUDECODE` removed. Images are passed as absolute file paths for the CLI's Read tool. The default model is `sonnet`, chosen for speed. Output is parsed as JSON, tolerating code fences and surrounding prose.
- **model_1 (segmenter).** The system prompt casts it as a "precise promptable image segmentation model" that returns pixel-coordinate polygons of 8–30 vertices. Each call gets two images: the clean frame, and a copy with a labelled 80 px coordinate grid and the prompts drawn on it (green +, red ×, magenta box).
  - Output: `{"polygon": [[x,y]…], "confidence": 0..1}`.
  - Validation: at least 3 vertices with nonzero area, clipped to the image; positive points inside; negative points outside; the outline within the box with 10 % padding.
  - On a violation it retries once with the problems spelled out. Remaining issues are shown in the UI (⚠︎) rather than hidden.
- **model_1 (propagation).** Each call gets up to 4 seed keyframes with filled, labelled masks, plus the target frame clean and with a grid.
  - Output: `{"masks": {label: polygon | null}}`.
  - Only labels that were seeded are kept, so labels outside r6 are dropped.
- **model_2 (depth).** The system prompt casts it as a monocular depth model. Each call gets the frame, plus a copy with the 12×16 cell grid and the mask outlines.
  - Output: `{"depth": 12×16 numbers}`.
  - Validation: the grid must be numeric. Its shape is resampled to 12×16 if different, values are clipped to [0,1], and NaN becomes 0.5.
- The model calls inside a lift run in parallel, with 6 workers by default.

## Libraries and stack
- **Backend:** Python, FastAPI, uvicorn, OpenCV (headless), NumPy, SciPy. SciPy is used only for the sparse bundle adjustment.
- **Frontend:** vanilla ES modules with no build step and no 3D library. The 3D view is a small custom canvas renderer (`web/viewer.js`): perspective projection, orbit and zoom, depth-sorted points, wireframe boxes.
- **SfM:** ORB (4000 features) with a ratio-test matcher.
  - Initial pair: frame 0 and the first frame with median flow > 6 % of the width. Essential matrix → recoverPose.
  - Other frames are registered nearest-first with PnP-RANSAC against the 3 nearest registered frames, then new points are triangulated.
  - Refinement: three rounds of multi-view re-triangulation and PnP, then Huber bundle adjustment.
  - Points need ≥ 3 views and < 2 px reprojection error to be kept.
  - The focal length is assumed to be 0.9 × the larger image side, since the design gives no calibration.
- **Persistence:** one folder per project under `data/` with JSON files. There is no database.
- **Jobs:** background threads, with progress stored in `state.json` and polled by the UI (1 s while running, 4 s otherwise).

## Layout, styling, interaction
- A single page with a dark header: project picker, upload button, demo button, four tabs (Reconstruct / Annotate keyframes / Lift to 3D / Explore objects), and a job status line with a progress bar.
- **Reconstruct.** Frame grid with a pose ✓/✗ per frame, and a 3D point-cloud preview.
- **Annotate.**
  - A horizontal frame strip with a ★ toggle for keyframes.
  - A large frame canvas: click adds a + point; Shift-click or right-click adds a − point; drag draws a box; dragging a point moves it; Alt-click deletes it.
  - A right sidebar with the label list (auto colour from a 10-colour palette), the active-label mask panel (Segment/Re-segment, Clear, Revert, seed checkbox, confidence and version, validation issues), and a list of all key masks with seed checkboxes.
  - Non-keyframes show their propagated masks faintly.
- **Lift.** Seed summary, a "frames to use" input, the Lift button, and a gallery of lifting frames with the propagated masks drawn on them.
- **Explore.**
  - 3D canvas: drag to orbit, wheel to zoom, click a box label to select it.
  - Object table: label, centre, size, points.
  - Buttons: "Show whole scene" and "Export JSON".
  - Focus centres the camera on the box at 3 × its largest side, thickens that box, and dims everything else.
- Colours: neutral greys and a blue accent (#2f6fed). Labels use a standard 10-colour categorical palette.

## Additions not in the design
- **Synthetic demo-scene generator.** Supplies an r1 so the app can be tried without a video. It is an input source, not a transformation.
- **Export JSON** of the boxes.
- **Revert** in the process-3 loop. This is a loop affordance, as the skill's mapping suggests.

## Known limitations
- The quality of masks and depth depends on how well a general vision-language model can locate pixels. On the demo scene the key masks are close, propagated masks are rough, and box sizes are within roughly 20–60 % of ground truth.
- The SfM is a compact implementation with no loop closure and no camera self-calibration. It handles slow, textured, roll-free handheld orbits best.

## Did the design remind me of a published system?

The structure (video → frames → SfM poses and point cloud; click-prompted keyframe segmentation
with a refine loop; propagation to all frames by the same segmenter; monocular depth from a
second model; lifting and fusing into 3D boxes; a 3D viewer with an object list) strongly
resembles the family of **SAM-based 3D annotation and labelling tools for video and RGB-D**.
Examples are segment-and-track pipelines built on SAM/SAM 2 plus COLMAP, such as "SA3D / Segment
Anything in 3D", "SAM-guided 3D annotation" tools, and open-vocabulary 3D labelling interfaces.
I did not identify one specific paper with confidence. The design has no references and no
names, and I did not look anything up.

Choices that came from that background knowledge rather than from the design:
- Reading **model_1 as a SAM-style promptable segmenter**: positive and negative clicks plus an optional box, the same model reused for propagation across frames (as in SAM 2 video tracking), and r9 as "seed masks".
- Reading **model_2 as monocular depth** (Depth-Anything / MiDaS style), aligned to the sparse SfM points by scale and shift.
- Reading **tool_2 execute as COLMAP-style structure-from-motion** producing camera poses (r3) and a sparse cloud (r4).
- **Multi-view voting** of scene points inside masks (as in SA3D / Gaussian Grouping-style mask lifting), and **gravity-aligned boxes** as the extracted 3D output.
- Rendering the result as a **3D viewer with a linked object table** and focus-on-select.

The rest is my own engineering default rather than recall of a specific system: the click
conventions, versioned masks, prompt and grid-overlay designs, depth grid size, voting thresholds,
and UI layout.
