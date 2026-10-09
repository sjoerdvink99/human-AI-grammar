# PLAN — System X (unknown-class discovery and incremental detector tuning)

Design: `design.json` (7 processes, no references, no images).
Plan written per the experiment instructions; the recommended defaults below were taken without waiting for confirmation.

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Backend | Python 3.12, FastAPI + uvicorn, `backend/app/` |
| model_1 (object proposal generator) | torchvision Faster R-CNN ResNet50-FPN v2 (COCO weights), used class-agnostically (max class score = objectness) |
| model_2 (vision-language model) | CLIP ViT-B/32 (`openai/clip-vit-base-patch32`, Hugging Face transformers), frozen |
| model_3 (large language model) | local Claude Code CLI: `claude -p --output-format json`, CLAUDECODE removed from env, wrapped in `llm.complete()` |
| tool_1 | scikit-learn K-means + t-SNE |
| tool_2 | backend data-processing functions + React annotation UI |
| tool_3 | PyTorch prompt-tuning pipeline over frozen CLIP features |
| Frontend | Vite + React + TypeScript, d3 for scatter/lasso/histogram/bars |
| Persistence | `data/` folder: images, crops, `state.json`, `.npy` embedding arrays |
| Sample data | `backend/scripts/fetch_sample.py` downloads ~200 COCO images |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| source_images | `SourceImage[]` (id, file, w, h) | uploaded / sample images | `backend/app/state.py` |
| object_crops | `Crop[]` (id, image_id, box, objectness, file) | proposals from model_1 | `state.py` |
| recognition_labels | `Crop.label: str` (known class or `"unknown"`) + `label_score` | model_2 zero-shot / tuned prompts | `state.py` |
| unknown_images | `list[crop_id]` with `label=="unknown"` | crops matching no known class | `state.py` (`Store.unknown_ids`) |
| unknown_embeddings | `np.ndarray [N,512]` aligned with crops | CLIP image features | `state.py` (`Store.emb`) |
| cluster_memberships | `int[]` per unknown crop | K-means cluster id | `state.py` (`Store.projection`) |
| cluster_overview | 2D t-SNE points + cluster colors | rendered scatter | `frontend/src/components/ClusterView.tsx` |
| lasso_region | polygon `[x,y][]` in projection coords | drawn by user | `ClusterView.tsx` |
| selected_cluster_images | crop ids inside polygon | grid | `ClusterView.tsx`, `tools.select_in_lasso` |
| class_name | `NewClass.name` | user-entered label | `state.py`, `NameClassForm.tsx` |
| sampled_images | crop ids (48 random unknowns) | browse grid | `RelatedView.tsx`, `tools.sample_unknown` |
| seed_image | crop id | clicked crop | `RelatedView.tsx` |
| related_images | crop ids (top 100 cosine) | grid | `tools.match_related` |
| phrase_prompt | str | template + instructions + few-shot examples + class name | `tools.compose_phrase_prompt` |
| raw_phrases | str | LLM reply | `NewClass.raw_phrases` |
| feature_phrases | `str[]` (≤10) | parsed, validated phrases | `tools.decompose_phrases` |
| selected_phrases | `str[]` | checked phrases | `PhrasePanel.tsx`, `NewClass.selected_phrases` |
| similarity_scores | `float[]` per unknown crop | CLIP image–text cosine | `models.VLM.class_similarity` |
| similarity_distribution | histogram | d3 histogram with range brushes | `FilterPanel.tsx` |
| filter_ranges | `{simple:[lo,hi], hard:[lo,hi]}` | user thresholds | `FilterPanel.tsx` |
| simple_candidates / hard_candidates | crop ids | crops within ranges | `tools.select_by_ranges` |
| curated_simple / curated_hard | crop ids | kept / reserved crops | `NewClass.curated_simple/hard` |
| phrase_embeddings | `[P,512]` | CLIP text features | `tools3.train_class` |
| text_prompt_init | `[512]` | mean of phrase embeddings | `training.py` |
| training_crops / training_targets | sub-crop features + soft targets | crop augmentation | `training.py` |
| tuned_text_prompts / tuned_visual_prompts | `[512]` per class | learned prompts | `Store.detector` |
| performance_metrics | per-class precision/recall/F1/AP + retention | evaluation | `training.evaluate` |
| performance_view | results panel | bars, table, detection gallery | `ResultsPanel.tsx` |

## Transformations (process order)

| # | Actor op | Function / component |
| --- | --- | --- |
| P1 | model_1 extract | `models.Detector.propose` (job `process_images`) |
| | model_2 assign | `models.VLM.encode_images` + `detector.classify` |
| | tool_2 select | `Store.unknown_ids` |
| | model_2 translate | embeddings kept from CLIP image encoder |
| P2 | tool_1 assign | `tools.cluster_and_project` (K-means) |
| | tool_1 translate | same function (t-SNE) → `ClusterView` scatter |
| | human select | lasso in `ClusterView` |
| | tool_2 select | `POST /api/lasso` → `tools.select_in_lasso` |
| | human assign | `NameClassForm` → `POST /api/classes` |
| P3 | tool_2 select | `GET /api/sample` |
| | human select | click in `RelatedView` |
| | tool_2 match | `GET /api/related/{id}` (cosine top-100) |
| | human assign | `NameClassForm` |
| P4 | tool_2 compose | `tools.compose_phrase_prompt` |
| | model_3 generate ~ | `llm.complete` (Claude CLI); regenerate button, loading state |
| | tool_2 decompose | `tools.decompose_phrases` (validation) |
| | human select | checkboxes in `PhrasePanel` |
| P5 | model_2 evaluate | `VLM.class_similarity` (auto on class creation) |
| | tool_2 translate | histogram in `FilterPanel` |
| | human specify | range brushes in `FilterPanel` |
| | tool_2 select | `tools.select_by_ranges` |
| | human select ×2 | remove Simple (uncheck), reserve Hard (check) |
| P6 | model_2 translate | `VLM.encode_texts(phrases)` |
| | tool_3 compose | mean → `text_prompt_init` |
| | tool_3 expand | `training.augment_crops` |
| | tool_3 train | `training.train_prompts` |
| P7 | tool_3 evaluate | `training.evaluate` |
| | tool_2 translate | `ResultsPanel` |

## Triggers

- P1: "Process images" button (after uploading or fetching sample images); runs as a background job with progress.
- P2 / P3: alternative tabs of the Discovery panel; both end with naming a class.
- P4 + P5: start automatically when a class is named (phrases generated, similarity computed).
- P6: "Train" button, enabled when ≥1 phrase is selected and ≥1 curated image exists; P7 runs right after.

## Open choices (defaults taken)

- Known classes: configurable list, default 10 COCO classes (person, car, bicycle, motorcycle, bus, truck, chair, dining table, bottle, cup). Unknown = best known-class cosine < threshold or softmax < 0.5.
- Layout: three-column dashboard (Data & classes | Discovery | Annotation) + bottom Results panel.
- Evaluation data: 20 % hold-out of curated crops as positives + hold-out negatives; known-class retention measured on all known crops.
- Trained classes become known classes in subsequent rounds (prompts frozen).
