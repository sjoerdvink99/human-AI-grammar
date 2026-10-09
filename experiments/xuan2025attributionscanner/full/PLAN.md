# PLAN — System X (attribution-based slice discovery & spurious-correlation mitigation)

The design has no references and no images. Plan confirmed by taking the recommended defaults below (controlled experiment, no waiting).

## Stack (repository was empty)

- **Backend**: Python 3.13, FastAPI + uvicorn, PyTorch (CNN, gradients, feature visualization, retraining), scikit-learn (KMeans, LabelSpreading), umap-learn (projection), Pillow (image encoding).
- **Frontend**: one static page (vanilla JS + SVG/CSS, no build step) served by FastAPI.
- **Tests**: pytest against the pipeline and the HTTP API.
- **Model provider**: the design's `model` is a *trained convolutional neural network classifier*, not a language model. Its two steps (`[model extract]`, `[model assign]`) need internal feature maps and gradients (for `tool_1`), which a hosted LLM cannot provide. They are implemented with an in-process PyTorch CNN behind one swappable interface (`backend/classifier.py: Classifier.extract / Classifier.assign`). The Claude Code CLI is therefore *not* used: no step in this design is a generative / language model step (no `~` anywhere). See NOTES.md.

## Dataset (default)

A synthetic, deterministic labeled image dataset ("shapes") generated at start-up with planted problems so that the workflow has something to find:
3 classes (circle, square, triangle) on noisy backgrounds; 85 % of circles carry a red corner tag, 85 % of triangles carry a striped background (spurious features); ~3 % of labels are flipped (mislabeled data). A separate test split has the tags independent of class, used to measure the effect of mitigation. Optionally `DATASET_DIR=/path/to/imagefolder` loads a real ImageFolder dataset instead.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| images | `uint8[N,64,64,3]` | the labeled image dataset | backend/dataset.py |
| labels | `int[N]` + class names | ground-truth class per image | backend/dataset.py |
| classifier | `SmallCNN` (versions `classifier_1`, `classifier_2`, …) | trained CNN | backend/classifier.py |
| features | `float[N,C,h,w]` (+ pooled `float[N,C]`) | internal feature maps per image | backend/classifier.py |
| predictions | `int[N]` | predicted class | backend/classifier.py |
| confidences | `float[N]` | softmax probability of the prediction | backend/classifier.py |
| attribution_masks | `float[N,64,64]` in [0,1] | Grad-CAM map per image | backend/attribution.py |
| weighted_features | `float[N,C]` | feature maps pooled with attribution weights | backend/attribution.py |
| positions | `float[N,2]` | UMAP 2-D projection | backend/projection.py |
| slice_memberships | `int[N]` | KMeans cluster id per image | backend/slicing.py |
| slice_metrics | table rows `{slice, size, accuracy, error_rate, mean_confidence, majority_label, majority_prediction, label_purity}` | per-slice metrics | backend/summarize.py |
| slice_regions | per slice: convex hull polygon + centroid | regions enclosing each slice in the projection | backend/summarize.py |
| slice_summaries | one 64×64 PNG per slice | optimization-based feature visualization of the slice's mean weighted feature direction | backend/featurevis.py |
| mosaic | SVG view: summaries placed at slice centroids over hulls/points | overview | frontend/app.js `renderMosaic` |
| slice_table | sortable HTML table | slices + metrics | frontend/app.js `renderSliceTable` |
| selected_slice | `int` | slice under inspection | frontend state `selectedSlice` |
| slice_images / slice_masks | image indices + masks of the slice | members of the selected slice | backend/inspect_slice.py |
| slice_heatmaps | PNG overlays (jet colormap blended over images) | attribution heatmaps | backend/inspect_slice.py |
| slice_annotations | `{slice, label: core\|spurious\|mislabeled, note, updated}` records | expert annotations | backend/annotate.py |
| spuriousness_scores | `float[S]` | probability each slice relies on spurious features | backend/propagate.py |
| target_slices | `int[]` | slices with spuriousness ≥ threshold | backend/mitigate.py |
| corrupted_images | `uint8[N,64,64,3]` | images with high-attribution regions replaced by Gaussian noise | backend/mitigate.py |

## Transformations (process order)

| process | step | function / component | file |
|---|---|---|---|
| 1 | `[model extract]` | `Classifier.extract` | backend/classifier.py |
| 1 | `[model assign]` | `Classifier.assign` | backend/classifier.py |
| 1 | `[tool_1 extract]` | `gradcam_extract` | backend/attribution.py |
| 1 | `[tool_1 compose]` | `compose_weighted_features` | backend/attribution.py |
| 1 | `[tool_2 translate]` | `project_umap` | backend/projection.py |
| 1 | `[tool_3 assign]` | `assign_slices` | backend/slicing.py |
| 2 | `[tool_5 evaluate]` | `evaluate_slices` | backend/summarize.py |
| 2 | `[tool_4 extract]` | `extract_slice_regions` | backend/summarize.py |
| 2 | `[tool_4 translate]` | `visualize_slices` | backend/featurevis.py |
| 2 | `[tool_5 compose]` | `compose_overview` (server) + `renderMosaic`/`renderSliceTable` (client) | backend/summarize.py, frontend/app.js |
| 3 | `[human select]` | click a mosaic tile / hull or a table row → `selectSlice` | frontend/app.js |
| 3 | `[tool_5 select]` | `select_slice_items` → `GET /api/slices/{id}` | backend/inspect_slice.py |
| 3 | `[tool_5 translate]` | `render_heatmap` → `GET /api/images/{i}.png?heatmap=1` | backend/inspect_slice.py |
| 4 | `[human assign]` | annotation form (core / spurious / mislabeled + note) → `POST /api/annotations` | frontend/app.js, backend/annotate.py |
| 4 | `[tool_6 evaluate]` | `propagate_spuriousness` (LabelSpreading over slice graph), run after every annotation change | backend/propagate.py |
| 4 | `[human modify]` (loop) | change / clear annotation of any slice, including slices whose estimate is wrong → back to step `[tool_6 evaluate]` | frontend/app.js |
| 5 | `[tool_7 select]` | `select_target_slices` | backend/mitigate.py |
| 5 | `[tool_7 modify]` | `corrupt_images` | backend/mitigate.py |
| 5 | `[tool_7 train]` | `retrain` → new classifier version; "Validate new classifier" reruns process 1+2 with it | backend/mitigate.py |

Process triggers: processes 1+2 run on start-up (and on "Re-run analysis" with a new classifier version); process 3 on selection; process 4's propagation on each annotation; process 5 on the "Mitigate & retrain" button.

## Open choices and defaults

| choice | default |
|---|---|
| dataset | synthetic shapes with planted spurious features (ImageFolder via `DATASET_DIR` optional) |
| CNN | 4-conv-layer CNN, 64×64 RGB input, trained from scratch on CPU/MPS |
| attribution (tool_1) | Grad-CAM on last conv layer |
| weighting (tool_1 compose) | attribution-weighted spatial average of last-layer feature maps, L2-normalised |
| projection (tool_2) | UMAP (cosine), fixed seed |
| clustering (tool_3) | KMeans on 2-D positions, k = 16 (configurable) |
| feature vis (tool_4) | gradient ascent from noise on the slice's mean weighted-feature direction with jitter + blur regularisation |
| propagation (tool_6) | sklearn LabelSpreading (kNN graph over slice centroids in weighted-feature space); core = 0, spurious = 1, mislabeled excluded |
| mitigation (tool_7) | threshold 0.5; Gaussian noise (σ = 0.5 of range) inside Grad-CAM mask > 0.5; retrain from scratch on modified training set |
| persistence | in memory; annotations also written to `data/annotations.json` |
| layout | left: mosaic/projection; right: slice table above slice inspector + annotation form; top bar: pipeline status, classifier versions, mitigation |
