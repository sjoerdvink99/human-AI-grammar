# PLAN — System X

The design has five processes and no goal, descriptions, representation descriptions, references or images.
Read together, the expressions describe a **visual slice-discovery and spurious-feature mitigation tool for an image classifier**:

1. the classifier extracts features and predicts; attribution masks weight the features; a projection and a clustering turn them into *slices*;
2. per-slice metrics, regions and visual summaries are composed into a *mosaic* (map) and a *slice table*;
3. a human selects a slice and inspects its images with attribution heatmaps;
4. the human annotates slices (core vs. spurious); a tool propagates this into spuriousness scores; the human revises annotations (loop);
5. slices flagged as spurious are selected, their attributed regions are corrupted, and the classifier is fine-tuned into `classifier_2`.

## Stack (repository was empty)

- Backend: Python 3.13, FastAPI + uvicorn, PyTorch (classifier, CAM), scikit-learn (t-SNE, k-means), SciPy (convex hulls), Pillow (images). In-memory state, annotations persisted to `data/annotations.json`.
- Frontend: a single static page (vanilla JS + SVG), served by FastAPI. No build step.
- Tests: pytest over the pipeline.

## Model provider decision

The two `[model …]` steps (`model extract`, `model assign`) are performed by the **image classifier under analysis** (`classifier_1`, an `artifact numeric` that `tool_7 train` later turns into `classifier_2`). They are non-generative (no `~`) and must output feature vectors and class predictions from a trainable network, so routing them through an LLM would break the train → `classifier_2` → re-analysis chain. They therefore go through one swappable function, `backend/model_provider.py::run_model(op, classifier, images)`, whose default provider is the local PyTorch classifier. The design contains no generative/LLM step, so the Claude CLI provider requested for the experiment is implemented in `backend/llm.py::call_llm` (`claude -p --output-format json`, `CLAUDECODE` removed) and registered as an alternative provider, but no design step calls it. See NOTES.md.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| images_1 | `uint8[N,64,64,3]` | analysis images (synthetic shapes dataset by default) | backend/data.py |
| labels_1 | `int[N]` | ground-truth class per image | backend/data.py |
| classifier_1 / classifier_2 | `SmallCNN` (torch) | trained classifier; versions kept in `State.classifiers` | backend/classifier.py |
| features_1 | `float[N,C,8,8]` | last-conv activation maps (pooled vector shown) | backend/pipeline.py |
| predictions_1 | `int[N]` | argmax class | backend/pipeline.py |
| confidences_1 | `float[N]` | max softmax probability | backend/pipeline.py |
| attribution_masks_1 | `float[N,64,64]` in [0,1] | class activation map for the predicted class | backend/pipeline.py |
| weighted_features_1 | `float[N,C]` | activation maps pooled with the attribution mask as weights | backend/pipeline.py |
| positions_1 | `float[N,2]` | t-SNE of weighted features | backend/pipeline.py |
| slice_memberships_1 | `int[N]` | k-means slice id (on positions_1; see NOTES) | backend/pipeline.py |
| slice_metrics_1 | list of rows | size, accuracy, error rate, mean confidence, majority label/prediction, label distribution | backend/pipeline.py |
| slice_regions_1 | per slice: hull polygon + centroid | convex hull in position space | backend/pipeline.py |
| slice_summaries_1 | per slice PNG | 2×2 grid of most central images with heatmap overlay | backend/pipeline.py |
| mosaic_1 | JSON spec → SVG | points, hulls, summary thumbnails at centroids | backend/pipeline.py, static/app.js |
| slice_table_1 | rows | metrics joined with summary + annotation | backend/pipeline.py, static/app.js |
| selected_slice_1 | int | slice clicked on mosaic or table | static/app.js |
| slice_images_1 / slice_masks_1 / slice_heatmaps_1 | index lists → PNG endpoints | images of the slice, their masks, overlay heatmaps | backend/pipeline.py, backend/app.py |
| slice_annotations_1 | record `{slice, verdict: core/spurious/unsure, concept, note}` | human annotation per slice | backend/pipeline.py |
| spuriousness_scores_1 | `float` per slice | annotation values propagated over slice centroids (Gaussian kernel) | backend/pipeline.py |
| target_slices_1 | list of slice ids | slices with score ≥ threshold | backend/pipeline.py |
| corrupted_images_1 | `uint8[N,64,64,3]` | target-slice images with top-attributed pixels replaced by noise | backend/pipeline.py |

## Transformations

| process | step | function | file |
| --- | --- | --- | --- |
| 1 | model extract | `model_extract` → `run_model("extract")` | pipeline.py / model_provider.py |
| 1 | model assign | `model_assign` → `run_model("assign")` | pipeline.py / model_provider.py |
| 1 | tool_1 extract | `tool1_extract_attributions` (CAM) | pipeline.py |
| 1 | tool_1 compose | `tool1_compose_weighted_features` | pipeline.py |
| 1 | tool_2 translate | `tool2_translate_positions` (t-SNE) | pipeline.py |
| 1 | tool_3 assign | `tool3_assign_slices` (k-means) | pipeline.py |
| 2 | tool_5 evaluate | `tool5_evaluate_slices` | pipeline.py |
| 2 | tool_4 extract | `tool4_extract_regions` | pipeline.py |
| 2 | tool_4 translate | `tool4_translate_summaries` | pipeline.py |
| 2 | tool_5 compose | `tool5_compose_mosaic` | pipeline.py + `renderMosaic`, `renderTable` in app.js |
| 3 | human select | click on hull/thumbnail/table row → `selectSlice` | app.js |
| 3 | tool_5 select | `tool5_select_slice` (`GET /api/slices/{id}`) | pipeline.py / app.py |
| 3 | tool_5 translate | `tool5_translate_heatmaps` (`GET /api/heatmap/{i}.png`) | pipeline.py / app.py |
| 4 | human assign | annotation form → `POST /api/annotations` | app.js / app.py |
| 4 | tool_6 evaluate | `tool6_evaluate_spuriousness` (run after every save) | pipeline.py |
| 4 | human modify | editing an existing annotation (loop) — history kept | app.js / pipeline.py |
| 5 | tool_7 select | `tool7_select_targets` | pipeline.py |
| 5 | tool_7 modify | `tool7_modify_corrupt` | pipeline.py |
| 5 | tool_7 train | `tool7_train` → `classifier_2` | pipeline.py / classifier.py |

## Open choices and defaults taken

- Model steps: see above. Data: synthetic 3-class shapes dataset with a planted spurious cue (red corner patch correlated with "circle" during pre-training), so the whole loop is demonstrable offline. A folder of `class/*.png` images can be loaded instead.
- Persistence: in memory; annotations written to disk.
- Layout: mosaic (left, large), slice table (right), slice inspector + annotation form (below), mitigation panel (bottom).
- After `classifier_2` is trained, a "Re-analyze with classifier_2" control re-runs processes 1–2 with the new version (processes 1 starts from a classifier; both versions are kept).
