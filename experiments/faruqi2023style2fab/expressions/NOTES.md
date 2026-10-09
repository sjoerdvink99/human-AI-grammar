# NOTES — decisions the design did not determine

The design contains only two process expressions. Goal, description, process descriptions,
representation descriptions, references and images are all empty, so everything below was my choice.

## Interpretation of the domain

| Open question | Choice |
| --- | --- |
| What kind of "mesh" / what `spatial` means | A 3D triangle mesh of an object meant for 3D printing. |
| What the categorical labels are | `functional` and `aesthetic`, one per segment. Functional segments must stay exactly as they are; aesthetic ones may be restyled. I inferred this from labels that a human corrects *before* a style prompt, followed by a model *modify* that drops the labels from the state. |
| What `labeled_examples` are | Records `{id, source, part, features[10], label}`: shape descriptors of known object parts with a functional/aesthetic label. |
| Where the default examples come from | Generated at server start from 8 procedural, part-annotated object families (vase, mug, bowl, ornament, box with knob, figurine, phone stand, wall hook) × 4 parameter variants = 108 examples. I assigned the part labels by hand (base/rim/interior/handle/plates = functional, outer body/knob/figure/crest = aesthetic). Users can upload a replacement JSON or download the current set. |
| What `comparison_1` is | A PNG made of the original and the stylised mesh rendered from the same two cameras, side by side, with captions. A live 3D side-by-side "Compare" view is also provided. |
| Process 2 | A human-adjustable segment count that re-runs decompose → match → assign on the same `mesh_2`. The result replaces the current segmentation, so the user can go on to process 1's label editing and styling with the new segments (the design ends process 2 at `resegmented_labels_1`; continuing into styling is my choice). Earlier segmentations are not kept, because the design never compares them; a warning says that label edits are discarded. |

## Algorithms (tool steps)

| Step | Choice |
| --- | --- |
| `[tool_1 modify]` | Weld coincident vertices, drop degenerate/duplicate faces, rotate Z-up to Y-up if the user says the file is Z-up (default Z for uploads, the usual printing convention), centre on the build plate, scale to unit bounding-box diagonal (the scale is kept to export in original units), then midpoint-subdivide to ≥ 20k faces or vertex-cluster decimate to ≤ 60k faces. |
| `[tool_2 extract]` | Spectral: over-segment into ~500 patches (farthest-point seeds grown by Dijkstra over the face dual graph, with crease-aware cost), build the patch affinity graph (shared edge length × exp(−angular cost/0.05); concave creases cost 5× more than convex ones), take the normalised Laplacian eigenvalues and choose k as the largest absolute eigengap in [max(2, #components), 8]. |
| `[tool_2 decompose]` | Ng–Jordan–Weiss spectral clustering: first k eigenvectors, rows normalised, area-weighted k-means++ (12 seeded restarts). Small disconnected fragments (< 0.4 % of area) are merged into the neighbour with the longest shared boundary. Segment count is limited to 2..16. |
| Segment descriptor | 10 features: area fraction, normal coherence (flatness), integrated dihedral curvature, build-plate contact, inward/outward facing w.r.t. the vertical axis, relative size, height of centre, distance from axis, elongation (PCA), up-facing. |
| `[tool_2 match]` | z-score the features using the example set's statistics, Euclidean k-nearest-neighbours (k = 5). |
| `[tool_2 assign]` | Inverse-distance-weighted vote; confidence = winning share. |
| `[tool_3 translate]` | Deterministic offscreen three.js rendering in the browser. |

## Model step (`[model modify]~`)

- **Provider:** the Claude Code CLI, `claude -p --output-format json --tools "" --system-prompt … --json-schema …`, run with `CLAUDECODE` removed and from the OS temp directory so it does not see the project. All of this is in `callModel()` in `server/llm.ts`. The default CLI model is used; `MODEL_NAME` overrides it.
- **Output representation:** a text model cannot return a 20k–60k-vertex mesh, so the model returns a *style program*: for each aesthetic segment, 1–4 displacement layers chosen from a fixed pattern set (noise, ridged, waves, spiral, stripes, bumps, cells, knurl) with amplitude, frequency, axis and sharpness, plus a colour, a summary sentence and a smoothing level. The same function then applies the program deterministically to `mesh_2` to make `mesh_3`. I did not count this as a separate tool step; it is how `model modify` is carried out.
- **Prompt:** system prompt that explains the role, the pattern vocabulary and the parameter ranges. The user prompt holds the object name, its dimensions, one line per segment (label, area %, flatness, position words such as "rests on the build plate" or "faces inward"), the style request, and the IDs of the aesthetic segments to style. These come only from the preceding state: mesh_2, segments_1, functionality_labels_2 and style_prompt_1.
- **Enforcing the constraint in code, not only in the prompt:** styling for segments that are not aesthetic is discarded with a warning; unknown patterns are dropped; numbers are clamped; colours are validated. Displacement is masked to 0 at every vertex that touches a functional face and blended in over a geodesic band of 3 % of the diagonal. The maximum relief is 2.5 % of the diagonal. A test checks that functional coordinates are bit-for-bit unchanged.
- **Generative handling:** spinner and status in the header, errors shown in the side panel, a "Stylize again" button to regenerate, a version history (v1, v2, …) of every `mesh_3` with its prompt, summary, program, warnings and comparison image, and a "Reuse prompt" button.

## UI / layout / styling

- Three columns: the left column holds the numbered steps (1 Model, 2 Segmentation, 3 Style), the centre holds the 3D viewer, and the right column holds the segment list and the results history. A dark header shows status.
- The viewer has three modes: **Functionality labels** (grey-blue = functional, orange = aesthetic; clicking a segment toggles its label, which is the human modify step), **Segments** (categorical palette; clicking selects a segment and shows its nearest labelled examples), and **Compare** (original and stylised side by side, same camera).
- Segments are highlighted on hover in both the viewer and the list. Each list row has a functional/aesthetic toggle, the auto label with its confidence, and an "edited" marker.
- `segment_count` is shown as an eigenvalue bar chart with the chosen k highlighted, plus a slider (2–16) and a "Re-segment & relabel" button.
- Style suggestions are offered as chips.
- Exports: binary STL of `mesh_3`, converted back to Z-up and the original units; PNG of `comparison_1`; JSON of the labelled examples.
- Sample meshes: vase, mug, bowl, figurine, phone stand, wall hook, from the same procedural generators with parameters that differ from those used for the examples. Uploads accept STL, OBJ and PLY.

## Stack and other engineering choices

- One npm package. Express + TypeScript (run with `tsx`) on the backend; Vite + React 19 + three.js on the frontend. `ml-matrix` handles the symmetric eigendecomposition. All other geometry code is hand-written.
- Server state is in memory, one session per loaded mesh, with no persistence. The frontend holds the label edits and the results history.
- Mesh transfer is JSON number arrays.
- Tests: `node:test` via `tsx` (`npm test`) covering the tool steps, process 2, output validation and preservation of functional geometry. A Playwright walkthrough (run outside the repo; screenshots in `docs/screenshots/`) covered process 1 and process 2 in the running app, including a real model call.

## Known limitations

- The segmentation heuristics are tuned on simple procedural shapes. On smooth objects the eigengap can over-split (for example, the bowl sample gives 8 wedge segments), which is the case process 2's segment-count control is there to fix.
- The default examples come from the same procedural families as the samples, so auto-labels on the samples are optimistic; real scanned or CAD models will need more correction.
- Displacement along vertex normals can self-intersect on very thin aesthetic walls. Relief is capped, but printability is not checked.

## Did the design remind me of a published system?

Yes. Taken together, the steps (mesh → preprocess → automatic segment count → spectral decomposition → match segments against a labelled dataset → assign functional/aesthetic labels → user corrects labels → text-prompt stylisation that preserves functional parts → compare original and stylised) strongly reminded me of **Style2Fab** (Faruqi et al., UIST 2023, "Style2Fab: Functionality-Aware Segmentation for Fabricating Personalized 3D Models with Generative AI"). As I remember it, Style2Fab segments meshes spectrally with an eigengap-based segment count, classifies segments as functional or aesthetic by similarity to a labelled dataset of Thingiverse models, lets users correct the labels, and uses Text2Mesh to stylise only the aesthetic segments.

Choices that came from that recollection rather than from the design:

- The label vocabulary `functional | aesthetic` and the reading of the domain as 3D-printable models. The design only says "label categorical".
- Spectral segmentation with an eigengap-estimated segment count for `extract`/`decompose`. The design only says extract/decompose.
- Treating `labeled_examples` as labelled parts of other models, compared by shape similarity.
- Restricting the stylisation to aesthetic segments, with functional geometry locked, and showing a side-by-side comparison as the final output.
- Framing the model step as producing a geometric displacement plus colour of the mesh surface, which echoes Text2Mesh's per-vertex displacement and colour. Text2Mesh itself is a CLIP-guided neural optimisation; with only a text LLM available, I replaced it with an LLM-written, deterministically applied style program, which is my own substitution.

Choices that were mine and not from Style2Fab: the patch-based spectral approximation, the descriptor features and kNN classifier, the procedural example set, the pattern vocabulary, the UI layout, and the version history.
