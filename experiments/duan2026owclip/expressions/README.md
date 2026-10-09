# System X

![Screenshot of the rebuilt app](screenshot.webp)

An interactive tool for discovering **novel object classes** in images and teaching them to a
detector: a detector finds objects, a vision-language model sorts them into known classes or
"unknown", and you explore the unknowns, name new classes, collect descriptive phrases, curate
simple and hard examples, then tune and evaluate text and visual prompts.
Built from `design.json` (Human-AI grammar). See `PLAN.md` and `NOTES.md`.

## Run

```bash
./run.sh            # creates .venv on first run, serves http://127.0.0.1:8000
.venv/bin/python -m pytest -q
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE`
removed from the environment) through `backend/llm.py::run_model`. To use a different provider,
replace `_claude_cli` or call `llm.set_provider(fn)`. To give a role its own model, set `MODEL_1`, `MODEL_2`
or `MODEL_3` (passed as `--model`).

Quick start: in **1 · Detect** click *Generate demo scenes* → *Run process 1* (about 1–2 min). Then lasso a cluster
in **2**, or pick a seed in **3**, and name a class. Then go through steps **4 → 7**.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_1 extract]` source_images → object_crops | `backend/pipeline.py::p1_extract_objects` |
| 1 | `[model_2 assign]` → recognition_labels | `pipeline.py::p1_recognize` |
| 1 | `[tool_2 select]` → unknown_images | `pipeline.py::p1_select_unknown` |
| 1 | `[model_2 translate]` → unknown_embeddings | `pipeline.py::p1_embed_unknown` |
| 2 | `[tool_1 assign]` → cluster_memberships | `pipeline.py::p2_cluster` (`kmeans`) |
| 2 | `[tool_1 translate]` → cluster_overview | `pipeline.py::p2_cluster` (`pca2`) + `frontend/app.js::viewClusters` scatter |
| 2 | `[human select]` → lasso_region | `app.js::viewClusters` pointer handlers |
| 2 | `[tool_2 select]` → selected_cluster_images | `pipeline.py::p2_select_in_lasso` |
| 2 | `[human assign]` → class_name | `app.js::viewClusters` "Assign class name" → `pipeline.py::assign_class_name` |
| 3 | `[tool_2 select]` → sampled_images | `pipeline.py::p3_sample` |
| 3 | `[human select]` → seed_image | `app.js::viewSeed` (click a tile) |
| 3 | `[tool_2 match]` → related_images | `pipeline.py::p3_match` |
| 3 | `[human assign]` → class_name | `app.js::viewSeed` → `assign_class_name` |
| 4 | `[tool_2 compose]` → phrase_prompt | `pipeline.py::p4_compose_prompt` |
| 4 | `[model_3 generate]~` → raw_phrases | `pipeline.py::p4_generate_phrases` (Regenerate keeps earlier rounds) |
| 4 | `[tool_2 decompose]` → feature_phrases | `pipeline.py::p4_decompose` |
| 4 | `[human select]` → selected_phrases | `app.js::viewPhrases` checkboxes → `PUT /api/p4/selected` |
| 5 | `[model_2 evaluate]` → similarity_scores | `pipeline.py::p5_score` |
| 5 | `[tool_2 translate]` → similarity_distribution | `app.js::histogram` |
| 5 | `[human specify]` → filter_ranges | `app.js::viewCurate` range inputs |
| 5 | `[tool_2 select]` → simple/hard candidates | `pipeline.py::p5_filter` |
| 5 | `[human select]` ×2 → curated_simple, curated_hard | `app.js::viewCurate` galleries → `PUT /api/p5/curated` |
| 6 | `[model_2 translate]` → phrase_embeddings | `backend/trainer.py::p6_embed_phrases` |
| 6 | `[tool_3 compose]` → text_prompt_init | `trainer.py::compose_text_prompt` |
| 6 | `[tool_3 expand]` → training_crops + training_targets | `trainer.py::expand_training_set` |
| 6 | `[tool_3 train]` → tuned_text/visual_prompts | `trainer.py::train_prompts` |
| 7 | `[tool_3 evaluate]` → performance_metrics | `trainer.py::evaluate_prompts` |
| 7 | `[tool_2 translate]` → performance_view | `app.js::metricBars` |

State lives in `data/project.json`, with images in `data/`.
