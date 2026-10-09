# System X — slice discovery & spurious-feature mitigation

![Screenshot of the rebuilt app](screenshot.webp)

Implements the five processes in `design.json` (Human-AI grammar): an image classifier is analysed into slices drawn on a mosaic; you inspect slices with attribution heatmaps, annotate them as core or spurious, and retrain the classifier with the spurious regions corrupted.

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn backend.app:app --port 8731
# open http://localhost:8731
```

On first start, `classifier_1` is trained on a biased synthetic split, which takes about 10 s; it is cached in `data/`. Set `DATASET_DIR=/path/with/<class>/<images>` to analyse your own images instead. With your own images there is no separate biased split, so `classifier_1` is trained on those same images.

Tests: `.venv/bin/python -m pytest -q`

## Walkthrough

1. On startup, processes 1 and 2 run for `classifier_1`. You can re-run them with **Analyze**, choosing the classifier version and the number of slices.
2. Click a slice thumbnail, a hull, or a table row to open it in the inspector. This is process 3.
3. Choose **core**, **spurious**, or **unsure**, optionally name the concept, and save. Spuriousness scores are recomputed and spread across the mosaic; switch **Region colour** to *spuriousness score* to see them. To revise an annotation, edit it and save again (the process 4 loop). Every edit is kept in the annotation history.
4. **Corrupt & retrain** (process 5) creates `classifier_N+1`. Then use **Analyze classifier_N+1** to compare.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model extract]` images → features | `pipeline.model_extract` → `model_provider.run_model("extract")` |
| 1 | `[model assign]` → predictions, confidences | `pipeline.model_assign` → `model_provider.run_model("assign")` |
| 1 | `[tool_1 extract]` → attribution_masks | `pipeline.tool1_extract_attributions` (class activation maps) |
| 1 | `[tool_1 compose]` → weighted_features | `pipeline.tool1_compose_weighted_features` |
| 1 | `[tool_2 translate]` → positions | `pipeline.tool2_translate_positions` (t-SNE) |
| 1 | `[tool_3 assign]` → slice_memberships | `pipeline.tool3_assign_slices` (k-means on positions) |
| 2 | `[tool_5 evaluate]` → slice_metrics | `pipeline.tool5_evaluate_slices` |
| 2 | `[tool_4 extract]` → slice_regions | `pipeline.tool4_extract_regions` (convex hulls) |
| 2 | `[tool_4 translate]` → slice_summaries | `pipeline.tool4_translate_summaries`, `GET /api/summary/{s}.png` |
| 2 | `[tool_5 compose]` → mosaic + slice_table | `pipeline.tool5_compose_mosaic`; rendered by `renderMosaic` / `renderTable` in `static/app.js` |
| 3 | `[human select]` → selected_slice | `selectSlice` in `static/app.js` |
| 3 | `[tool_5 select]` → slice_images, slice_masks | `pipeline.tool5_select_slice`, `GET /api/slices/{s}` |
| 3 | `[tool_5 translate]` → slice_heatmaps | `pipeline.tool5_translate_heatmap`, `GET /api/heatmap/{i}.png` |
| 4 | `[human assign]` → slice_annotations | annotation form → `POST /api/annotations` |
| 4 | `[tool_6 evaluate]` → spuriousness_scores | `pipeline.tool6_evaluate_spuriousness`, runs after every save |
| 4 | `[human modify]` (loop) | the same form, prefilled; `revision` and `annotation_history` |
| 5 | `[tool_7 select]` → target_slices | `pipeline.tool7_select_targets` |
| 5 | `[tool_7 modify]` → corrupted_images | `pipeline.tool7_modify_corrupt` |
| 5 | `[tool_7 train]` → classifier_2 | `pipeline.tool7_train` → `classifier.train`; `POST /api/mitigate` |

The model steps go through `backend/model_provider.run_model`. A Claude Code CLI provider (`backend/llm.call_llm`) is available but unused, because the design has no generative step. See NOTES.md.
