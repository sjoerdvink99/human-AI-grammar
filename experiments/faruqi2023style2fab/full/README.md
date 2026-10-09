# System X — function-preserving mesh stylization

![Screenshot of the rebuilt app](screenshot.webp)

This web app implements `design.json`. You load an OBJ, and the app segments it and labels each segment functional or aesthetic. You review and correct those labels, then describe a style. The aesthetic regions are restyled while functional geometry stays exact, and the result appears next to the original.

## Run

```bash
npm install            # three.js for the 3D viewer
python3 server.py      # needs numpy + scipy; open http://127.0.0.1:8000
npm test               # python unit tests
```

The model step calls the local Claude Code CLI (`claude -p --output-format json`) without the `CLAUDECODE` environment variable. Optional settings: `S2F_MODEL` (model alias) and `S2F_MODEL_TIMEOUT` (seconds). To swap providers, replace `call_model()` in `s2f/llm.py`.

Sample meshes are in `samples/` and can be regenerated with `python3 scripts/make_samples.py`. The labeled example library is built on first start and cached in `data/labeled_examples.json`. Start with `--rebuild-examples` to regenerate it.

## Design → code

### Representations
| Design id | Code |
|---|---|
| `mesh_1` | `session["mesh_1"]` (`s2f.mesh.Mesh`, parsed by `parse_obj`); `state.mesh_1` in `web/app.js` |
| `labeled_examples_1` | `s2f/examples.py::load_labeled_examples` → `ExampleIndex` |
| `mesh_2` | `session["mesh_2"]`; `state.mesh_2` |
| `segment_count_1/2` | `session["segment_count"]` + `segment_count_history`; `#segCount` input |
| `segments_1/2` | `session["segments"]` (face → segment id), `segments_version`; `state.segments` |
| `matches_1/2` | `session["matches"]`; `state.matches`, shown in the segment detail card |
| `functionality_labels_1/2`, `resegmented_labels_1` | `session["labels_history"]`; `state.functionality_labels` (`auto` = classifier, `label` = current) |
| `style_prompt_1` | `#stylePrompt` textarea |
| `mesh_3` | `session["style_rounds"][i]["mesh_3"]`; `state.rounds` |
| `comparison_1` | split-screen viewer `#compViewer` + side panel `#compInfo` |

### Process 1 — Function-preserving mesh stylization
| Step | Server | Code |
|---|---|---|
| `[tool_1 modify]` mesh_1 → mesh_2 | `POST /api/standardize` | `s2f/standardize.py::standardize` |
| `[tool_2 extract]` → segment_count_1 | `POST /api/extract` | `s2f/segmentation.py::estimate_segment_count` |
| `[tool_2 decompose]` → segments_1 | `POST /api/decompose` | `s2f/segmentation.py::decompose` |
| `[tool_2 match]` → matches_1 | `POST /api/match` | `s2f/classify.py::match` |
| `[tool_2 assign]` → functionality_labels_1 | `POST /api/assign` | `s2f/classify.py::assign` |
| `[human modify]` → functionality_labels_2 | (sent with stylize, `POST /api/labels`) | `web/app.js::modifyLabel` (click in the 3D view, list toggles, F/A keys) |
| `[human specify]` → style_prompt_1 | — | `#stylePrompt`, `web/app.js::stylizeMesh` |
| `[model modify]~` → mesh_3 | `POST /api/stylize` | `s2f/stylize.py::stylize` (`generate_program` → `llm.call_model`, `validate_program`, `apply_program`) |
| `[tool_3 translate]` → comparison_1 | — | `web/app.js::renderComparison` |

### Process 2 — Adjust segmentation granularity
| Step | Code |
|---|---|
| `[human modify]` segment_count_1 → segment_count_2 | `#segCount` + "Re-segment" button, `web/app.js::resegment` |
| `[tool_2 decompose]` → segments_2 | `POST /api/decompose {segment_count}` (reuses mesh_2's cached spectrum) |
| `[tool_2 match]` → matches_2 | `POST /api/match` |
| `[tool_2 assign]` → resegmented_labels_1 | `POST /api/assign` (id reported as `resegmented_labels_n`) |
