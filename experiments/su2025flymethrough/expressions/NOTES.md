# NOTES — decisions the design did not determine

The design gave five process expressions and nothing else: no goal, no descriptions, no
representation descriptions, no references, no images. Everything below is my choice.

## Overall interpretation
- **Reading of the system:** I read it as mapping facilities from a drone video: a 3D
  reconstruction, interactive point-prompted segmentation, propagation through the video, lifting
  to 3D against the mesh, and a map with a facility list. The word "facility" in
  `facility_list_1` / `selected_facility_1` is the only domain hint. I made the demo content an
  industrial site (storage tanks, warehouses, a solar array).
- **How the processes connect:** one application with four tabs: Reconstruct (process 1),
  Annotate (processes 2 + 3), Locate (process 4), Map (process 5). Processes 2 and 3 share one view
  because process 3 is the refine loop on process 2's masks.
- **Triggers** (no descriptions were given): process 1 starts when a video is uploaded. The model
  steps in processes 2 and 3 run when the user presses Segment / Re-segment. Process 4 runs as one
  job when the user presses "Propagate & locate". Process 5's compose step runs when the Map tab
  opens or after a new locate result.

## Representations and data formats
- `drone_video_1`: an uploaded file (any format OpenCV/FFmpeg decodes), stored in the project folder.
- `video_frames_1*`: 24 uniformly sampled frames by default (setting: 4–80), JPEG, at most 960 px wide.
- `camera_poses_1`: per frame `K, R, t, center`, and whether the frame was registered. The world
  frame is ground-aligned (z up, ground plane z≈0) and in metres. Metric scale comes from a
  user-entered **flight altitude** (default 60 m). I added that field because SfM has no scale.
  Intrinsics come from a **focal length / image width** setting (default 0.8) and are not estimated.
- `mesh_1`: a **2.5D heightfield** (≈220 cells across, NaN where there is no support), plus an
  orthophoto texture built from the most nadir camera per cell, plus an OBJ export. I chose a
  heightfield over a full 3D mesh because it makes ray intersection and map rendering simple.
- `object_types_1*`: free-text labels, normalised to lower case, de-duplicated, max 40 characters.
  Each annotated object gets exactly one type.
- `annotation_points_1*`: `{x, y, positive}` in frame pixels, one list per annotated object. An
  object is (frame, type, points, rounds[], current_round, confirmed).
- `masks_1*`, `propagated_masks_1*`, `confirmed_masks_1*`: a **single polygon per object per
  frame**, in pixel coordinates. A confirmed mask is a mask with a `confirmed` flag, not a copy.
- **Versioning (process 3):** each Segment press is a numbered round that stores its points and
  mask. Editing points after a mask exists bumps `points_version` and hides the mask, because the
  design's state after `[human modify]` has no masks. Any earlier round can be restored.
- `depth_maps_1*`: a coarse **16 × 9 grid** (rows follow the aspect ratio) of distances from the
  model. Shown as a TURBO-coloured image.
- `segmentation_clouds_1*`: up to 1500 world points per (object, frame). They come from the masked
  pixels (mask eroded by 2 px), lifted with the depth map after a robust scale and shift fit
  (`a·d + b`) against ray distances to the mesh on the grid cell centres.
- `intersection_points_1*`: hits where the same pixel rays meet the mesh. A hit is kept if it
  agrees with the cloud distance within 20%. If fewer than 30% agree, all hits are kept.
- `bounding_boxes_1*`: oriented in yaw only (vertical boxes). The orientation comes from
  `minAreaRect`, the extents from 4–96th percentiles in the box's own axes, and z from the
  2–98th percentiles. Objects of the same type whose footprints overlap by more than 30% are
  merged into one facility.
- `facility_list_1*`: id (F1…), type, colour, centre x/y/z, length/width/height, footprint area,
  volume, frames seen, and surface point count.
- `map_view_1` / `focused_map_view_1`: a Three.js 3D view of the textured mesh with translucent
  boxes and labels. Focus flies the camera to the box, highlights it, dims the others and the
  mesh, and opens a card with stats and crops of the facility from the frames where it was masked.

## Model steps (Claude Code CLI behind `backend/model_provider.py::call_model`)
- Invocation: `claude -p <prompt> --output-format json --json-schema <schema> --tools Read
  --allowedTools Read --add-dir <image dir> --no-session-persistence --append-system-prompt <role>`,
  started with `CLAUDECODE` removed from the environment. The model reads images with its Read tool.
  I use `structured_output` and fall back to parsing JSON from `result`. One retry on CLI failure;
  240 s timeout.
- **model_1 (segmentation)** has one system prompt shared by both of its uses:
  - Points → mask: the model gets the clean frame plus a copy with a faint 100 px coordinate grid
    and the clicks drawn (green = include, red = exclude), and the coordinates as text. It returns
    `{polygon, confidence, note}`.
  - Validation happens where the mask is produced: the polygon is clipped to the frame and must
    have area ≥ 30 px. Include points must be inside and exclude points outside (4 px tolerance).
    If a check fails, the model is asked again once with the violations listed. Any remaining
    warnings are shown on the object, and "Confirm all valid" skips those masks.
  - Propagation: one call per target frame. The model gets every reference frame with its
    confirmed masks drawn and numbered, plus the target frame with a grid. It returns
    `{objects: [{object_id, visible, polygon}]}`. Unknown ids, invisible objects, and degenerate
    polygons are dropped.
- **model_2 (depth)** has a separate system prompt. It gets the frame with the cell grid drawn and
  returns `{depth: rows × cols}`. The output is checked for shape (resampled if wrong), finite
  values, and positivity.
- Concurrency: 4 parallel CLI calls in process 4. Propagation runs before depth (design order),
  and depth is only requested for frames that have masks.
- Target frames for propagation: up to N registered frames (default 8), spread evenly, excluding
  the reference frames.

## Deterministic steps
- tool_1: OpenCV `VideoCapture`, uniform sampling.
- tool_2: my own incremental SfM. It uses SIFT (8000 features, contrast 0.02), ratio-test
  matching against the next three frames, fundamental-matrix RANSAC, initialisation with an
  essential matrix and `recoverPose`, PnP-RANSAC registration, triangulation with a 1° parallax
  and 3 px reprojection threshold, and scipy sparse bundle adjustment (Huber loss) every 4 frames
  and at the end. After that come RANSAC ground-plane alignment, altitude scaling, and a
  median-per-cell heightfield (linear and nearest interpolation, 5×5 median filter, dilated
  support mask). I didn't use COLMAP because it isn't installed.
- tool_3 and tool_4: as described above. tool_4 compose runs on the server (facility records,
  colours, counts); the 3D rendering and the `modify` focus run on the client.

## Stack, layout, styling, interaction
- Python FastAPI + uvicorn, numpy/scipy/OpenCV, JSON-file persistence, background threads for jobs
  with progress polling (1 s). The frontend is no-build static ES modules plus Three.js from npm
  (OrbitControls, CSS2DRenderer).
- Layout: a dark header with the tabs and a project picker, a 330 px left panel for controls, and
  the main area for views. The Map tab puts the facility table in a 420 px right panel. The look
  is a light neutral theme with a fixed 8-colour type palette.
- Annotation interactions: click = include point, shift-click or right-click = exclude point,
  click an existing point = remove it. "New object" uses the type chosen in the dropdown. A frame
  that has objects cannot be deselected.
- Map interaction: click a row or a box to focus, click again or press "Show all" to reset.
- Added for usability and testing, not part of the design's steps: the synthetic demo video
  generator and ground truth, `scripts/eval_demo.py`, project deletion via the API, and per-object
  statistics in the Locate tab.

## Verification performed
- `pytest`: 5 tests pass (ray/mesh intersection, projection round-trip, mask validation, box
  extraction and merging, and reconstruction of the demo video).
- End-to-end on the demo video through the API and in headless Chromium, with no console errors.
  All 24 frames registered (reprojection error 0.33 px). The metric scale was within 1% of truth
  (Umeyama scale 0.993) and camera residual was 1.7 m. Four objects segmented in one round each
  (~8 s per call); a refine round and a revert both worked. Propagation to 6 frames found all 4
  objects in every frame, and depth fits were within about ±4–5%. Four facilities were located:
  tanks within 1.3–2.3 m of the true centre with ~17×15 m footprints (truth 16×16), the warehouse
  4.4 m off and oversized, and the solar array 8.9 m off and too small because the annotated mask
  only covered the part visible in that frame. A locate run with 6 frames takes about 1.5–2 minutes.
- Known limitation: the heightfield from sparse SfM points is coarse. Tall objects come out as
  rounded mounds, so box heights are underestimated (tanks ~8–9 m against 12 m true).

## Did the design remind me of a published system?
Not one specific paper that I can name with confidence. The structure matches a family of
pipelines I know: point-prompted segmentation with SAM (Kirillov et al., 2023), video mask
propagation with SAM 2 (Ravi et al., 2024), where one model both segments from clicks and
propagates (as `model_1` does here), monocular depth estimation (MiDaS / Depth Anything) as
`model_2`, and photogrammetry or SfM (COLMAP-style) for camera poses and the mesh. Systems that
lift 2D SAM masks into 3D scenes (e.g. SA3D, "Segment Anything in 3D") are related, as is
drone-based infrastructure inventory work. I never looked anything up.

These choices came from that background knowledge, not from the design:
- treating `model_1 extract` as a **SAM-style promptable segmenter** with include/exclude clicks,
  and using the same model role for propagation (SAM 2 convention);
- treating `model_2 translate` as **monocular depth estimation**, and aligning its relative depth
  to scene scale with a scale and shift fit (standard practice for MiDaS-style outputs);
- treating `tool_2 execute` as **SfM/photogrammetry** that produces camera poses and a mesh, and
  scaling it from flight altitude;
- reading `tool_3 execute` as ray/mesh intersection used to snap lifted points onto the
  reconstructed surface;
- the industrial "facility" demo content (tanks, warehouses, solar arrays).

The Claude CLI can't run SAM, SAM 2 or a depth network, so these roles are filled by Claude
reading images and returning polygons or depth grids. The interface for each model role
(inputs, schemas, validation) is written so a dedicated model could be swapped in behind
`call_model` or behind the two pipeline functions.
