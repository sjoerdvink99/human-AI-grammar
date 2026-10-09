# Implementation notes — decisions the design did not determine

## Stack and architecture
- **Backend:** Python standard-library `ThreadingHTTPServer` with numpy and scipy. I chose these because they were already installed and spectral segmentation needs sparse eigen-solvers. There is no web framework and no database.
- **Frontend:** one HTML page with plain ES modules and three.js (npm, served from `node_modules` through an import map). There is no bundler and no UI framework.
- **State:** in-memory sessions keyed by a random id. Nothing persists across server restarts except the cached labeled-example library.
- **The pipeline runs as one endpoint per transformation.** The frontend calls them in order and shows each one as a step with its status and output. Re-segmentation (process 2) reuses the same `decompose → match → assign` endpoints with a new count.
- **"tool_3 = 3D modeling and rendering software" (a plugin host)** is replaced by the browser app itself. tool_3's `translate` is a three.js split-screen renderer.

## Model step (`[model model modify]~`)
- **Provider:** all model calls go through `s2f/llm.py::call_model`, which runs `claude -p <prompt> --output-format json --tools "" --system-prompt …` with `CLAUDECODE` removed from the environment. The timeout is 240 s, with one retry on malformed JSON.
- **CLIP-guided stylisation is not available.** The design calls for a CLIP-guided neural mesh stylisation method, which needs a GPU, a differentiable renderer and CLIP; none of these are available. The model step is therefore split in two:
  1. The text model gets the style prompt plus a short written description of every segment: its label, flat or curved, position (top/middle/bottom), facing direction, area share and elongation. It returns a **style program** as JSON.
  2. Deterministic code validates the program and applies it.
- **Style program format:** `{interpretation, base_color, segments:[{id, pattern, amplitude 0–1, frequency 1–40, sharpness 0–1, color, accent_color, rationale}]}`.
- **Patterns:** a fixed set of eight: smooth, noise, ridges, ribs, waves, bumps, cells (Voronoi), spikes. Displacement is along vertex normals, and the maximum depth is 2.5% of the bounding-box diagonal. Colour blends `color` and `accent_color` according to the pattern value.
- **"Preserving functional geometry" is enforced in code, not only in the prompt:**
  - Entries for functional or unknown segment ids are dropped, and the drop is shown as a validation note.
  - Every vertex touching a functional face has zero displacement.
  - Displacement fades in with a smoothstep over 4 vertex rings.
  - After stylising, the server checks that functional vertices are unchanged and shows the maximum deviation, which is 0, in the comparison panel.
- **Resolution for stylisation:** before displacement, mesh_2 is midpoint-subdivided until it has at least 15k faces, so that relief can show up. Subdivision does not move functional surfaces, because the new vertices lie on the original triangles. mesh_3 therefore has more faces than mesh_2.
- **Generative handling (`~`):**
  - While the model works, the UI shows a spinner and an elapsed-time counter.
  - Errors show a Retry button.
  - Every run is kept as a "round" chip so earlier results can be compared. Re-running with an edited prompt or edited labels creates a new round.
  - Nothing is committed: OBJ download is an explicit user action after review.

## Segmentation and classification (tool_1, tool_2)
- **Standardisation (tool_1 modify):**
  - Welds duplicate vertices.
  - Converts to Y-up. The user chooses Y or Z up on load (default Y).
  - Places the mesh on y=0, centres it in x/z and scales it to a unit bounding-box diagonal.
  - Resamples to 2.5k–6k faces: vertex-clustering decimation (binary search on cell size) when above, midpoint subdivision when below.
  - The transform is stored so that exports return to the original units and orientation.
- **Segment count (tool_2 extract):**
  - Computes the normalised Laplacian of the face dual graph, using Katz–Tal-style affinity: geodesic + angular distance, with concave creases weighted 1.0 and convex creases 0.4, `w = exp(-d)`.
  - Takes the 16 smallest eigenvalues.
  - Picks the k (2–15, at least the number of connected components) with the largest **log-scale** eigengap minus a small penalty per extra segment (0.02·k).
- **Partition (tool_2 decompose):**
  - k-means++ (6 restarts) on row-normalised eigenvectors.
  - Clusters are split into connected components, and pieces under 1% of the area or 12 faces are merged into the neighbour they share the longest border with.
  - The final count can therefore differ from the requested one, and the UI says so.
  - Segments are numbered top-down.
- **Labeled examples:** no dataset was provided, so I generate one procedurally: 8 object families (vase, bowl, mug, pen holder, figurine on plinth, wall hook, planter on legs, phone stand) × 3 random variants.
  - Each part is labeled functional or aesthetic by hand-written rules, for example base, inner walls, handle, legs and mounting plate are functional; outer walls, ornaments and figure bodies are aesthetic.
  - Each example goes through the same pipeline, and each segment takes the area-majority label of the parts it covers. The result is 24 examples and 151 labeled segments.
  - The sample OBJs use different random seeds from the library. Leave-one-family-out accuracy is about 84%.
- **Match (tool_2 match):**
  - Each segment gets 19 scale-invariant descriptors: area fraction, relative size, neighbour count, boundary ratio, normal coherence (planarity), mean dihedral angle, elongation/flatness (PCA), relative height, mean normal-y, build-plate contact, inwardness (normals toward the vertical axis), concave-border fraction, and a 6-bin D2 shape distribution.
  - Features are z-scored and weighted, then matched by k-NN (k=5) with similarity `exp(-(d/(0.5·median d))²)`.
- **Assign (tool_2 assign):** a similarity-weighted vote, plus "functional relationship" rules:
  - build-plate contact → functional (score ≥ 0.95)
  - inward-facing surface → +0.25
  - planar contact-like face → +0.1
  - The threshold is 0.5. Confidence and reasons are shown with every label.

## Interaction and layout
- **Three columns:**
  - Left: load panel (sample menu, OBJ upload, up axis), a step list showing each tool step with its actor/operation and output, the granularity control (process 2) and a collapsible view of the labeled-example library.
  - Centre: the main 3D view.
  - Right: segment list with Functional/Aesthetic toggles and confidence bars, a detail card for the selected segment (reasons and top-5 matches with similarity bars), and the style prompt with four suggestion chips.
- **Comparison** (step 5) is a full-width section that appears after the first stylisation. One camera is shared by the two halves of a split canvas (original in neutral grey, stylized with vertex colours). The side panel shows the interpretation, the per-segment program table, the functional geometry check and validation notes. It offers PNG snapshot, stylized OBJ download (with vertex colours, original units) and original OBJ download.
- **Colours:** functional is blue (#2f6fdf), aesthetic is orange (#e8912d) and the selected segment is red. Each segment's lightness varies slightly so neighbours with the same label stay distinguishable. A "Color by segment" mode uses a 16-colour categorical palette.
- **Label editing (human modify):** click a segment in the 3D view to select it, then use the toggle, the detail-card buttons or the F/A keys. Edited rows are marked "edited". The header switches from `functionality_labels_1` to `functionality_labels_2` once any label differs from the automatic one.
- **Re-segmentation (process 2):** the segment count is edited with −/+ and a number field (2–15). If the user has corrected labels, a confirm dialog warns that re-segmentation replaces them, because the design says the labels are recomputed. The count history is shown (e.g. "7 (estimated) → 4").
- **Stylize** is disabled until labels exist and the prompt is non-empty. It is refused, with a message, if no segment is aesthetic. Ctrl/Cmd+Enter submits.
- **Samples:** six procedurally generated OBJs (in mm, Y-up) are bundled, because no example meshes were provided.

## Not implemented
- Physical fabrication or slicing. The design's goal calls this downstream, so the app stops at the OBJ download.

## Did the design remind me of a published system?
Yes. The design closely matches **Style2Fab** (Faruqi et al., UIST 2023, "Style2Fab: Functionality-Aware Segmentation for Fabricating Personalized 3D Models with Generative AI"). From memory, that system is a Blender plugin that segments Thingiverse models spectrally, classifies segments as functional or aesthetic by similarity to a labeled dataset, and stylises the aesthetic segments with Text2Mesh (CLIP-guided).

Choices that came from that knowledge rather than from the design:
- **Normalised-Laplacian spectral clustering on the face dual graph, with an eigengap estimate of the segment count.** The design only says "spectral mesh segmentation" and "estimates the number of segments". The eigengap detail is my recollection of how such systems estimate k.
- **The label vocabulary "functional / aesthetic" and the build-plate rule.** The idea that the surface touching the print bed and surfaces that interact with other objects are functional comes from my memory of Style2Fab's taxonomy of external and internal functionality. The design only says "functional relationships".
- **Treating "match" as similarity to segments from a library of labeled reference models.** The design says this. My memory that the original used a set of labeled 3D-printable models (Thingiverse) led me to build a library of everyday printable objects (vases, mugs, hooks, planters, stands).
- **Showing the stylized result next to the original and keeping the user's corrected labels as the mask for stylisation.** This matches what I recall of the plugin's UI flow, but the design also states it.
- **The vertex-displacement-plus-vertex-colour output format for mesh_3,** which mirrors what Text2Mesh produces (per-vertex displacement along normals and per-vertex colour). The substitution of a text model writing a procedural style program is my own, forced by the lack of CLIP.

I did not look up the paper or code. Everything else, including descriptors, rule weights, layout, colours and prompts, is my own choice.
