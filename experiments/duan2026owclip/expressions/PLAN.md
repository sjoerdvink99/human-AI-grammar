# PLAN — System X (interactive novel-class discovery & prompt tuning for an object detector)

The design has no goal, descriptions, representation descriptions, references or images.
Reading the seven processes together: a detector finds objects in source images, a
vision-language model recognises them against a known vocabulary, the unrecognised ones are
embedded, and a human discovers new classes (by lassoing clusters or by seed search), gets
descriptive phrases from an LLM, curates simple/hard positive examples via a similarity
histogram, and then text + visual prompts are tuned and evaluated.

## Stack (repository was empty)
- Backend: Python 3 + FastAPI + Pillow + NumPy (venv in `.venv`), JSON-file persistence in `data/`.
- Frontend: single-page vanilla JS (ES modules) + SVG, served statically by FastAPI. No build step.
- Model provider: every model step goes through `backend/llm.py::run_model()`, which runs
  `claude -p ... --output-format json` with `CLAUDECODE` removed from the env. Swap the provider there.
- Tests: pytest with a fake provider.

## Representations
| id | type | contents | file |
|---|---|---|---|
| source_images | list[Image] | uploaded or demo scene images | backend/store.py |
| object_crops | list[Crop] | crop png + box + source id | backend/pipeline.py |
| recognition_labels | list[str] per crop | one of the known vocabulary or `unknown` (+confidence) | pipeline.py |
| unknown_images | list[Crop id] | crops labelled `unknown` | pipeline.py |
| unknown_embeddings | dict id→float[32] | model-scored attribute vector (shared image/text space) | pipeline.py |
| cluster_memberships | dict id→int | k-means cluster | pipeline.py |
| cluster_overview | SVG scatter | PCA 2-D projection coloured by cluster | frontend/app.js |
| lasso_region | polygon in view coords | drawn on the scatter | app.js |
| selected_cluster_images | list[id] | points inside lasso | pipeline.py |
| class_name | str | human-typed new class name | store (classes[]) |
| sampled_images | list[id] | random sample of unknowns | pipeline.py |
| seed_image | id | human-picked | app.js |
| related_images | list[id] | k nearest neighbours of seed | pipeline.py |
| phrase_prompt | str | composed LLM prompt | pipeline.py |
| raw_phrases | str | LLM output text | pipeline.py |
| feature_phrases | list[str] | split/cleaned phrases | pipeline.py |
| selected_phrases | list[str] | checked phrases | store |
| similarity_scores | dict id→float 0..1 | model-judged match to class_name | pipeline.py |
| similarity_distribution | SVG histogram | | app.js |
| filter_ranges | {simple:[lo,hi], hard:[lo,hi]} | range sliders | app.js |
| simple_candidates / hard_candidates | list[id] | filtered by ranges | pipeline.py |
| curated_simple / curated_hard | list[id] | human-kept subsets | store |
| phrase_embeddings | list[float[32]] | attribute vectors of phrases | pipeline.py |
| text_prompt_init | float[32] | mean of phrase embeddings | trainer.py |
| training_crops / training_targets | augmented images + soft targets | | trainer.py |
| tuned_text_prompts / tuned_visual_prompts | float[32] / float[F] | learned prompt vectors | trainer.py |
| performance_metrics | list[{variant, metric, value}] | | trainer.py |
| performance_view | SVG grouped bars + table | | app.js |

## Transformations
| process | actor op | function | file |
|---|---|---|---|
| 1 | model_1 extract | `p1_extract_objects` (one Claude vision call per source image → boxes) | pipeline.py |
| 1 | model_2 assign | `p1_recognize` (contact sheets → label from known vocabulary or unknown) | pipeline.py |
| 1 | tool_2 select | `p1_select_unknown` | pipeline.py |
| 1 | model_2 translate | `p1_embed_unknown` (contact sheets → attribute vectors) | pipeline.py |
| 2 | tool_1 assign | `p2_cluster` (k-means) | pipeline.py |
| 2 | tool_1 translate | `p2_overview` (PCA) + scatter render | pipeline.py, app.js |
| 2 | human select | lasso on scatter | app.js |
| 2 | tool_2 select | `p2_select_in_lasso` (point in polygon) | pipeline.py |
| 2 | human assign | class-name field + "Assign" | app.js |
| 3 | tool_2 select | `p3_sample` | pipeline.py |
| 3 | human select | click a sampled image | app.js |
| 3 | tool_2 match | `p3_match` (cosine kNN) | pipeline.py |
| 3 | human assign | class-name field + "Assign" | app.js |
| 4 | tool_2 compose | `p4_compose_prompt` | pipeline.py |
| 4 | model_3 generate~ | `p4_generate_phrases` (Claude text) | pipeline.py |
| 4 | tool_2 decompose | `p4_decompose` | pipeline.py |
| 4 | human select | checkboxes | app.js |
| 5 | model_2 evaluate | `p5_score` (contact sheets → 0..1 per image) | pipeline.py |
| 5 | tool_2 translate | histogram render | app.js |
| 5 | human specify | two range sliders on histogram | app.js |
| 5 | tool_2 select | `p5_filter` | pipeline.py |
| 5 | human select ×2 | toggle tiles in simple / hard galleries | app.js |
| 6 | model_2 translate | `p6_embed_phrases` (Claude text → attribute vectors) | pipeline.py |
| 6 | tool_3 compose | `compose_text_prompt` | trainer.py |
| 6 | tool_3 expand | `expand_training_set` (augmentations) | trainer.py |
| 6 | tool_3 train | `train_prompts` (NumPy gradient descent) | trainer.py |
| 7 | tool_3 evaluate | `evaluate_prompts` | trainer.py |
| 7 | tool_2 translate | grouped bar chart | app.js |

## Images
None in the design.

## Open choices (defaults taken)
- Provider: Claude Code CLI; model_1/model_2/model_3 are distinct prompts (and optional per-role `--model` via env).
- Embedding space: since a CLI LLM cannot emit real CLIP embeddings, model_2 maps both images and text into a
  fixed 32-attribute space (scores 0..1) — a shared, interpretable image–text space.
- Persistence: `data/project.json`; multiple classes supported, one "active class" at a time.
- Layout: left stepper with seven stages, active-class picker in the header.
- Demo data: programmatically drawn scenes (known: house, tree, car, sun, cloud; novel: fish, umbrella, mushroom, star, kite).
