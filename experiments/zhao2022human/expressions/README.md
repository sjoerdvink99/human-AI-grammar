# System X — concept-based visual analysis of an image classifier

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 6 processes). An analyst inspects an image classifier
(`model_1`) by defining visual concepts from image patches, training a small concept extractor
(`model_2`) in a human-in-the-loop cycle, then using the concept to diagnose the classifier's errors
and compare it with another classifier (`model_3`).

## Run

Requirements: Python 3.9+ with Pillow and NumPy, and the Claude Code CLI (`claude`) on `PATH`, logged in.

```bash
python3 server/app.py          # generates data/dataset on first start, serves http://localhost:8765
```

Open the page, press **Run model_1 on dataset** (≈30 s), then work left to right through the tabs.
Use your own data by putting images in `data/dataset/<class>/*.png|jpg` (or set `DATASET_DIR`) and
deleting `data/work/`.

Environment: `PORT` (8765), `MODEL_1` (sonnet), `MODEL_3` (haiku, default comparison), `MODEL_WORKERS` (4),
`MODEL_TIMEOUT` (300 s), `CLAUDE_BIN` (claude).

Tests: `python3 -m unittest discover tests` · UI smoke test (server running, `npm i --no-save playwright`):
`node scripts/smoke_ui.mjs`.

## Model provider

All model_1 / model_3 calls go through `call_model()` in `server/provider.py`, which runs
`claude -p … --output-format json --allowedTools Read --model <m>` with `CLAUDECODE` removed.
Replace that one function to use another provider. `model_2` is trained locally (NumPy logistic regression).

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[model_1 assign]` images → predicted_labels | `pipeline.classify_images` (`server/pipeline.py`) |
| 1 | `[tool_1 decompose]` → patches | `pipeline.make_patches` |
| 1 | `[model_1 extract]` → embeddings | `pipeline.embed_images` (16 named attributes, see `ATTRIBUTES`) |
| 1 | `[tool_2 translate]` → layout | `analysis.pca_layout` |
| 1 | `[tool_2 compose]` → patch_view | `renderPatchView` / `scatter` (`web/app.js`) |
| 2 | `[tool_4 evaluate]` → model_metrics | `analysis.model_metrics` (run at the end of process 1) |
| 2 | `[tool_2 translate]` → model_summary | `renderOverview` bar chart |
| 3 | `[human specify]` patch_filter | filter form + brush on patch view (`renderFilterForm`, `scatter.onBrush`) |
| 3 | `[tool_2 select]` → filtered_patches | `analysis.filter_patches` via `POST /api/filter` |
| 3 | `[human select]` → selected_examples | click / shift-click in `renderFiltered` |
| 3 | `[human specify]` concept_name | concept name field |
| 3 | `[human assign]` → labeled_patches + concept_labels | `POST /api/concept/assign` (starts process 4) |
| 4 | `[tool_3 expand]` → augmented_patches | `concepts.augment` |
| 4 | `[model_1 extract]` → augmented_embeddings | `pipeline.embed_images` inside `app.process_4` |
| 4 | `[model_2 train]` → concept_extractor | `concepts.train_extractor` |
| 4 | `[model_2 evaluate]` → concept_scores | `concepts.score` |
| 4 | `[tool_2 compose]` → scored_view | `renderConcept` (scatter + histogram) |
| 4 | `[human specify]` confidence_filter | sliders on the Concept tab |
| 4 | `[tool_2 select]` → candidate_patches | `concepts.candidates` via `POST /api/concept/<n>/candidates` |
| 4 | `[human evaluate]` → concept_judgment | ✓/✗ per candidate + judgment text |
| 4 | `[human assign]` (loop) | `POST /api/concept/<n>/judge` → labels updated, `process_4` reruns; rounds kept |
| 5 | `[tool_4 select]` → concept_patches | `analysis.concept_patches` |
| 5 | `[tool_1 extract]` → concept_images | `analysis.concept_images` |
| 5 | `[tool_4 evaluate]` → tcav_scores + confusion_matrix | `analysis.tcav_scores`, `analysis.confusion` |
| 5 | `[tool_2 compose]` → analysis_view | `renderAnalysis` |
| 5 | `[human evaluate]` → diagnosis | Diagnosis field, `POST /api/concept/<n>/diagnosis` |
| 6 | `[human specify]` comparison_model | model menu / custom id on Compare tab |
| 6 | `[model_3 assign]` → comparison_predictions | `pipeline.classify_images(role="model_3")` in `app.process_6` |
| 6 | `[tool_4 evaluate]` → other_confusion_matrix | `analysis.confusion` |
| 6 | `[tool_4 evaluate]` → difference_matrix | `analysis.difference` |
| 6 | `[tool_2 translate]` → comparison_view | `renderComparison` |
| 6 | `[human evaluate]` → comparison_judgment | judgment field, `POST /api/concept/<n>/comparison_judgment` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
