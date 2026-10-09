# System X — attribution-based slice discovery and spurious-correlation mitigation

An interactive visual analytics app, built from `design.json`. It lets an ML expert find, inspect and annotate problem slices of an image dataset without metadata, spread the expert's "spurious" judgements to similar slices, and retrain the CNN with the spurious regions covered by noise.

![screenshot](docs/screenshot.png)

## Run

```bash
./run.sh            # creates .venv with uv on first run, serves http://localhost:8000
PORT=8791 ./run.sh  # use another port
```

At start-up the server builds the dataset and trains `classifier_1`, then runs processes 1 and 2. This takes about a minute on a laptop CPU, and the header shows progress. Options (environment variables):

| variable | default | effect |
|---|---|---|
| `DATASET_DIR` | unset | use an ImageFolder directory (`class_name/*.png`) instead of the synthetic dataset; images are resized to 64×64 |
| `N_TRAIN` | 3000 | size of the synthetic training set |
| `PERSIST_ANNOTATIONS` | 1 | write annotations to `data/annotations_v{version}_k{k}.json` and reload them |

Tests: `.venv/bin/python -m pytest -q tests`

### Demo dataset

The default dataset is synthetic shapes (circle, square, triangle) with planted problems. 93% of circles carry a red corner tag, 93% of triangles have a striped background, and 3% of labels are flipped. The test split has tags and stripes independent of the class, so the versions table reports test accuracy and accuracy on the four groups where a shortcut points to the wrong class.

### Workflow

1. **Mosaic** (left): every slice's synthesized summary image sits at its slice centre in the UMAP projection, over the slice region. The colour of the border and region shows spuriousness; a badge shows the expert's annotation.
2. **Slices table** (right): click a header to rank slices by accuracy, errors, confidence, spuriousness and so on.
3. Click a tile, region or row to **inspect** the slice. Its images appear with Grad-CAM heatmaps, misclassified ones first and outlined in red.
4. **Annotate** the slice as core, spurious or mislabeled, with an optional note. Spuriousness is propagated to all other slices immediately. Override any estimate by annotating that slice, and repeat until satisfied.
5. **Mitigation**: pick the spuriousness threshold and the attribution level to cover. *Preview targets* shows the target slices and sample images (original, attribution, corrupted). *Mitigate & retrain* trains `classifier_{n+1}` on the corrupted data and analyses it again (validation pass). Earlier classifiers stay selectable in the header and in the versions table.

## Design → code map

| process | step | implementation |
|---|---|---|
| 1 Explainable Data Slice Finding | `[model extract]` | `Classifier.extract` — `backend/classifier.py` |
| | `[model assign]` | `Classifier.assign` — `backend/classifier.py` |
| | `[tool_1 extract]` | `gradcam_extract` — `backend/attribution.py` |
| | `[tool_1 compose]` | `compose_weighted_features` — `backend/attribution.py` |
| | `[tool_2 translate]` | `project_umap` — `backend/projection.py` |
| | `[tool_3 assign]` | `assign_slices` (KMeans) — `backend/slicing.py` |
| 2 Slice Summarization | `[tool_5 evaluate]` | `evaluate_slices` — `backend/summarize.py` |
| | `[tool_4 extract]` | `extract_slice_regions` — `backend/summarize.py` |
| | `[tool_4 translate]` | `visualize_slices` — `backend/featurevis.py` |
| | `[tool_5 compose]` | `compose_overview` — `backend/summarize.py`; drawn by `renderMosaic`, `renderSliceTable` — `frontend/app.js` |
| 3 Interactive Slice Inspection | `[human select]` | click handlers → `selectSlice` — `frontend/app.js` |
| | `[tool_5 select]` | `select_slice_items`, `GET /api/slices/{id}` — `backend/inspect_slice.py`, `backend/server.py` |
| | `[tool_5 translate]` | `render_heatmap`, `GET /api/images/{i}.png?heatmap=1` — `backend/inspect_slice.py` |
| 4 Slice Annotation & Spuriousness Propagation | `[human assign]` | annotation form → `POST /api/annotations` → `App.annotate` — `frontend/app.js`, `backend/pipeline.py` |
| | `[tool_6 evaluate]` | `propagate_spuriousness` (runs after every annotation change) — `backend/propagate.py` |
| | `[human modify]` (loop) | re-annotate or clear any slice; propagation runs again — same form and endpoint |
| 5 Spurious Correlation Mitigation | `[tool_7 select]` | `select_target_slices` — `backend/mitigate.py` |
| | `[tool_7 modify]` | `corrupt_images` — `backend/mitigate.py` |
| | `[tool_7 train]` | `retrain` → `classifier_{n+1}`, then `App.analyze` again — `backend/mitigate.py`, `backend/pipeline.py` |

Orchestration and per-version state (`Analysis`) are in `backend/pipeline.py`; the HTTP API is in `backend/server.py`.

### Model provider

The design's `model` is a trained convolutional neural network classifier, not a language model, and no step is generative (`~`). The two model steps sit behind one swappable class, `backend/classifier.py: Classifier` (`extract`, `assign`). A replacement must stay differentiable, because Grad-CAM (tool_1) and feature visualization (tool_4) need gradients through its `body`/`head`. No LLM is called; see `NOTES.md`.
