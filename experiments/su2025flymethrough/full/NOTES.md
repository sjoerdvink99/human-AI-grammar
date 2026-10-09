# NOTES — decisions the design did not determine

The design fixes the processes, actors, representations and their order. Everything below was my choice.

## Stack and libraries

| Decision | Choice |
| --- | --- |
| Application shape | One web app: FastAPI backend (`backend/`) + React/TypeScript/Vite frontend (`frontend/`), served together by uvicorn after `npm run build`. |
| Backend language | Python, because SfM, ray casting and clustering are easiest with pycolmap/numpy/scipy. |
| tool_1 frame extraction | ffmpeg (binary from the `imageio-ffmpeg` wheel; no system ffmpeg was installed), `fps=2` as the design says, long side capped at 1280 px, JPEG q2. |
| tool_2 photogrammetry | pycolmap 4.2: SIFT (peak threshold lowered to 0.002 for more features), single shared camera, exhaustive matching up to 150 frames and sequential (overlap 20) above that, incremental mapping with relaxed registration thresholds; the largest model is kept. These options came from testing: the defaults split my test video into two models. |
| Mesh | COLMAP's dense MVS needs CUDA, so the mesh is built from the sparse model: each view's observed points are Delaunay-triangulated in image space, and triangles are kept only when they are small in the image (<15% of width) and have similar depths (ratio <1.25). Then the triangles from all views are merged. The result is coarse and spiky but works for ray casting and as a map backdrop. |
| World frame | The scene is rotated so the mean camera "up" becomes +Y (gravity alignment) and centred on the camera path. SfM scale is arbitrary. A metric scale is estimated from the median of the model_2 depth/SfM depth ratios and used only for displayed sizes (marked "≈"). |
| Lens model | Pinhole from COLMAP's SIMPLE_RADIAL intrinsics; radial distortion is ignored in ray casting. |
| tool_3 | numpy/scipy (`backend/localize.py`). |
| tool_4 | three.js with OrbitControls in the browser. |
| Persistence | A folder per project under `data/`, with `state.json` (written atomically) plus frames, `geometry.npz`, `mesh.json`, `observations.json`, depth grids and per-facility intersection points. Several projects can exist, and a dropdown switches between them. |
| Background work | P1 and P4 run as background threads, and the UI polls every 1.5 s while a job runs. P2/P3 segmentation calls are synchronous requests that show a spinner. |

## Model steps (all via `call_model()` → `claude -p --output-format json --json-schema … --tools Read`, CLAUDECODE removed)

- **Image input:** images are passed as absolute file paths that the CLI opens with its Read tool, and the frame directory is added with `--add-dir`. Structured output comes from `--json-schema` and is read from `structured_output`, falling back to parsing `result`. On error, the call is retried once.
- **model_1 role prompt (system):** "interactive video object segmentation model for indoor drone footage … outline exactly one physical object as a tight polygon".
- **Mask format:** a polygon. The model returns pixel vertices, which are stored normalized to 0..1 and rasterized on the server whenever pixels are needed.
- **Segmentation (P2/P3):** the prompt contains the clean frame, a copy with the clicks drawn on it (green = positive, red = negative), the click coordinates in pixels, and the facility type in P2 only (P3's preceding state has only frames and points, so the type is left out of the refinement prompt).
- **Mask validation:** at least 3 vertices, non-degenerate, less than 90% of the image, every positive click inside and every negative click outside. If it fails, the call is retried once with the problems listed as feedback, then an error is shown.
- **Edge snapping:** the validated polygon is tightened to image edges with OpenCV GrabCut, seeded by the polygon and the clicks. If GrabCut changes the area by more than ±50% or loses a positive click, the model polygon is kept. I count this as part of the model_1 implementation, not a separate step.
- **Propagation (P4):** the prompt contains the reference frame with the confirmed outline drawn on it, the polygon coordinates, the facility type, and the next 4 consecutive frames. The model returns `{frame, visible, polygon}` for each. Propagation continues batch by batch from the last visible frame, stops at the first frame where the object is not visible, and is capped at 16 frames. It only goes forward in time ("consecutive frames").
- **Depth (model_2):** the system prompt is a "monocular metric depth estimation model". The model returns a 16×9 grid of z-depths in metres, using typical indoor sizes as scale cues. The grid must be 9×16 and positive, or the call is retried once. Values are clamped to 0.1–60 m, bilinearly interpolated, and cached per frame.
- **Model choice:** the CLI's default model is used. `SYSTEMX_MODEL` overrides it.

## Localization details (tool_3)

- **translate:** up to 400 masked pixels are sampled per frame. A per-frame scale is computed as the median of SfM z over model depth at the observed keypoints. Each sampled pixel is then back-projected with the scaled depth, which gives the segmentation cloud.
- **execute:** rays are cast through the same pixels (Möller–Trumbore, triangles culled to the cloud's neighbourhood). For each ray, the first mesh hit inside a ±35% window around the depth estimate is kept ("depth-guided"). Rays with no hit inside the window fall back to the depth point. If fewer than 20% of rays hit the mesh, the depth points are used for that facility. The UI reports the mesh-hit ratio.
- **extract:** points are clustered by Euclidean connectivity (eps = 2.5 × median 5-NN distance) and the largest cluster is kept. The box is gravity-aligned and oriented by PCA in the horizontal plane, with 2–98 percentile extents.
- **Repeat runs:** localizing again replaces the boxes of the facilities that were re-run.

## Interaction and layout

- **Tabs:** there are four tabs that follow the processes: 1 Reconstruct, 2 Annotate & refine (P2 + P3), 3 Localize (P4), 4 Review map (P5). The tabs after Reconstruct are disabled until frames exist.
- **Frame selection:** a horizontal filmstrip of all 2-FPS frames. Clicking a frame toggles its selection. Selected frames also appear as pills, and the active one is shown large.
- **Facility types:** 12 preset chips (door, elevator, stairs, fire extinguisher, exit sign, restroom, information desk, vending machine, trash bin, bench, water fountain, ramp) plus a "custom…" text field, and an optional free-text description. Clicking on the frame is enabled only after a type is chosen, which keeps the design's specify → select order.
- **Clicks:** left click adds a positive point, shift+click or right-click adds a negative point, and clicking an existing point removes it. Masks are shown as translucent polygons coloured by type (a stable hash into a 12-colour palette).
- **Refinement loop (P3):** the Refine panel loads the latest points, and "Update mask" runs model_1 again. Each round's points and mask are kept. Hovering a round number shows that round's mask dashed, so it can be compared with the current one, and clicking a round restores it (as a new round). Refining or reverting clears confirmation and earlier propagation.
- **Review before commit:** a mask counts for P4 only after "Confirm mask". Localization runs on all confirmed annotations when the user presses "Localize confirmed facilities".
- **Localize tab:** each facility gets a strip with the confirmed frame, the propagated frames and their masks, a heat-map thumbnail of the model_2 depth (warm = near), and box statistics. A progress line names the current actor and step.
- **Review tab:** the three.js map shows the vertex-coloured mesh, the flight path (toggle), the sparse points (toggle), translucent coloured boxes and screen-space labels. The facility list shows type, description, approximate size and frame count. Selecting a facility highlights its box and animates the camera (700 ms) toward it from the side of the drone camera that first saw it. Only the list selects; clicking boxes in 3D was not added because the design has the user select from the list.
- **Styling:** neutral light UI with a dark header, system font and cards.

## Test data and verification

- `scripts/make_test_video.py` ray-casts a textured 8×6×3 m room containing four box-shaped "facilities" (30 s, 640×360). On it, all 60 frames were registered. The extinguisher came out at 0.37×0.74×0.31 m (true size 0.4×1.0×0.4) and the cabinet at 1.03×0.86×0.45 m (true 1.0×1.1×0.6). The untextured table top gets few mesh hits, so its box is too long and too flat (2.16×0.34×1.77 m against a true 1.2×0.75×0.8 m). This is a limitation of meshing from sparse points.
- `tests/test_tools.py` covers rasterization, depth scaling, depth-windowed ray casting and the oriented box.
- The full UI flow (P1–P5) was run in headless Chromium with Playwright, and every transformation was reached.

## Did the design remind me of a specific published system?

Not one I can name with confidence. The parts it describes (a commodity drone flown by hand indoors, 2-FPS sampling, photogrammetry for poses and mesh, click-prompted video segmentation with propagation, monocular depth, depth-guided ray casting into a mesh, and oriented 3D boxes on a web 3D map) look like a recent HCI or accessibility research prototype for mapping indoor points of interest. I don't know the specific paper, and I did not look for it.

Choices that came from general background knowledge rather than from the design:

- I treated model_1 as a **SAM 2-style** promptable video segmenter, with positive/negative clicks, mask refinement and forward propagation, and model_2 as a **Depth Anything / ZoeDepth-style** metric depth model. This shaped the prompts (clicks drawn on the frame, a metric depth grid).
- I used **COLMAP** (pycolmap) for "photogrammetry software" and three.js for the "web-based 3D visualization tool".
- The **preset facility list** (elevator, restroom, ramp, exit sign, etc.) comes from general knowledge of indoor accessibility and wayfinding mapping, because the design only says "predefined or custom facility types".
- **Gravity-aligned boxes oriented by yaw** follow common practice in indoor 3D object detection. The design only says "oriented 3D bounding boxes".
