# Plan — System X: function-preserving mesh stylization

The repository was empty, so I picked a minimal stack and went ahead without waiting for confirmation, as the experiment instructions say.

## Stack (recommended default, adopted)
- **Backend:** Python 3 standard-library `http.server` (ThreadingHTTPServer) with numpy and scipy, which were already installed. No web framework.
- **Frontend:** a single page in plain ES modules, plus three.js (installed from npm into `web/vendor` and loaded through an import map). No bundler.
- **Model:** the local Claude Code CLI (`claude -p --output-format json --tools ""`, started with `CLAUDECODE` removed from the environment), called only through `s2f/llm.py::call_model()`.
- **Persistence:** in-memory sessions. Labeled examples are cached to `data/labeled_examples.json`.

## Representations
| id | type | contents | file |
|---|---|---|---|
| mesh_1 | `Mesh` (vertices Nx3, faces Mx3) | the uploaded OBJ, or a bundled sample | s2f/mesh.py, server.py |
| labeled_examples_1 | list of `{name, segments:[{features,label}]}` | procedurally built reference objects whose segments are labeled functional or aesthetic | s2f/examples.py |
| mesh_2 | `Mesh` + normalisation transform | mesh_1 normalised to a unit scale and resampled to about 3–6k faces | s2f/standardize.py |
| segment_count_1/2 | int | number of parts. Estimated by eigengap, edited by the user | s2f/segmentation.py |
| segments_1/2 | int per face (face → segment id) + per-segment stats | spectral partition of mesh_2 | s2f/segmentation.py |
| matches_1/2 | list of `{segment, example, example_segment, label, similarity}` | nearest labeled segments per segment | s2f/classify.py |
| functionality_labels_1/2, resegmented_labels_1 | `{segment: "functional"/"aesthetic", confidence, reasons}` | per-segment label | s2f/classify.py, web/app.js |
| style_prompt_1 | string | the user's text | web/index.html |
| mesh_3 | `Mesh` + vertex colors | mesh_2 subdivided, with aesthetic regions displaced and coloured; functional vertices are bit-identical | s2f/stylize.py |
| comparison_1 | side-by-side render (two synced three.js viewports) + PNG snapshot | web/app.js |

## Transformations
| process | actor op | function | file |
|---|---|---|---|
| 1 | tool_1 modify | `standardize()` | s2f/standardize.py |
| 1 | tool_2 extract | `estimate_segment_count()` (normalised-Laplacian eigengap) | s2f/segmentation.py |
| 1,2 | tool_2 decompose | `decompose()` (spectral clustering on the face dual graph) | s2f/segmentation.py |
| 1,2 | tool_2 match | `match()` (kNN over segment descriptors against labeled_examples) | s2f/classify.py |
| 1,2 | tool_2 assign | `assign()` (similarity vote + functional-relationship rules) | s2f/classify.py |
| 1 | human modify | click a segment in the 3D view, or toggle it in the segment list | web/app.js |
| 1 | human specify | style prompt textarea | web/index.html |
| 1 | model modify ~ | `stylize()`: the model writes a validated per-segment style program, which is applied deterministically to aesthetic regions only | s2f/stylize.py + s2f/llm.py |
| 1 | tool_3 translate | `renderComparison()`: side-by-side synced viewers + snapshot | web/app.js |
| 2 | human modify | segment-count stepper + "Re-segment" | web/app.js |

## Open choices (defaults taken)
- The model is text-only, so it cannot run CLIP-guided optimisation. Instead it writes a style program (pattern, amplitude, frequency and colours for each aesthetic segment), and deterministic code applies that program to the geometry.
- Layout: three columns — a pipeline/stepper on the left, the 3D view in the centre, segments and labels on the right. The comparison appears full width underneath.
- Up axis: Y by default, and the user can switch to Z on load.
