# System X — unknown object class discovery and incremental detector tuning

![Screenshot of the rebuilt app](screenshot.webp)

A visual analytics web app built from `design.json`. You find object crops that the detector cannot recognise, name a new class (by clustering or by retrieving related images), curate LLM-generated visual feature phrases and training images, and then incrementally tune the detector with new text and visual prompts while the base model stays frozen.

## Run

```bash
./run.sh            # first run: creates backend/.venv, builds frontend, serves http://localhost:8000
```

Then click **Fetch sample images (COCO)** (or **Upload images…**), followed by **Process images**.

Development: `cd backend && .venv/bin/uvicorn app.main:app --reload` and `cd frontend && npm run dev` (Vite proxies `/api` and `/files`).
Tests: `cd backend && .venv/bin/pytest -q`; type check and build: `cd frontend && npm run build`.

Requirements: Python 3.12 with `uv`, Node 20, and the Claude Code CLI (`claude`) on PATH for the language model step. On first use, CLIP ViT-B/32 and Faster R-CNN weights (about 770 MB) download automatically.
LLM provider: `backend/app/llm.py::complete()` runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Set `LLM_PROVIDER=fake` for offline tests. Set `LLM_MODEL` to pick a model, and `CLAUDE_BIN` if the CLI is not on PATH.

## Layout

| Panel | Design processes |
| --- | --- |
| Data & classes (left) | 1 Detect unknown objects; list of named classes |
| Class discovery (centre), tabs *Clusters* / *Related images* | 2 and 3, alternative modes ending in naming a class |
| Annotation (right) | 4 feature phrases, 5 similarity filtering, trigger for 6 |
| Results display (bottom) | 7 performance view, detection inspection |

## Design → code map

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[model_1 extract]` source_images → object_crops | `backend/app/models.py::ProposalGenerator.propose` (Faster R-CNN, class-agnostic) called by `tools.process_images` |
| 1 | `[model_2 assign]` → recognition_labels | `backend/app/detector.py::classify` (CLIP zero-shot + tuned prompts), `tools.relabel` |
| 1 | `[tool_2 select]` → unknown_images | `state.Store.unknown_ids` |
| 1 | `[model_2 translate]` → unknown_embeddings | `models.VisionLanguageModel.encode_images` (stored in `Store.emb`) |
| 2 | `[tool_1 assign]` → cluster_memberships | `tools.cluster_and_project` (K-means), `POST /api/clusters` |
| 2 | `[tool_1 translate]` → cluster_overview | `tools.cluster_and_project` (t-SNE) + `frontend/src/components/ClusterView.tsx` |
| 2 | `[human select]` → lasso_region | lasso drawing in `ClusterView.tsx` |
| 2 | `[tool_2 select]` → selected_cluster_images | `tools.select_in_lasso`, `POST /api/lasso` |
| 2, 3 | `[human assign]` → class_name | name form in `DiscoveryPanel.tsx`, `POST /api/classes`, `tools.validate_class_name` |
| 3 | `[tool_2 select]` → sampled_images | `tools.sample_unknown`, `GET /api/sample` |
| 3 | `[human select]` → seed_image | click in `RelatedView.tsx` |
| 3 | `[tool_2 match]` → related_images | `tools.match_related` (cosine top 100), `GET /api/related/{id}` |
| 4 | `[tool_2 compose]` → phrase_prompt | `tools.compose_phrase_prompt` (`PHRASE_TEMPLATE`) |
| 4 | `[model_3 generate]~` → raw_phrases | `llm.complete` via `tools.generate_phrases` (background thread, Regenerate button) |
| 4 | `[tool_2 decompose]` → feature_phrases | `tools.decompose_phrases` (validation, at most 10) |
| 4 | `[human select]` → selected_phrases | checkboxes in `PhrasePanel.tsx`, `POST /api/classes/{n}/phrases/select` |
| 5 | `[model_2 evaluate]` → similarity_scores | `VisionLanguageModel.class_similarity` via `tools.compute_similarity` (runs when a class is named) |
| 5 | `[tool_2 translate]` → similarity_distribution | histogram in `FilterPanel.tsx` |
| 5 | `[human specify]` → filter_ranges | draggable Simple/Hard bands and number inputs in `FilterPanel.tsx` |
| 5 | `[tool_2 select]` → simple/hard candidates | `tools.select_by_ranges`, `POST /api/classes/{n}/candidates` |
| 5 | `[human select]` → curated_simple | click to remove Simple candidates (`FilterPanel.tsx`), `POST …/curate` |
| 5 | `[human select]` → curated_hard | click to reserve Hard candidates (`FilterPanel.tsx`), `POST …/curate` |
| 6 | `[model_2 translate]` → phrase_embeddings | `training.run_training` → `encode_texts` |
| 6 | `[tool_3 compose]` → text_prompt_init | mean of phrase embeddings in `training.run_training` |
| 6 | `[tool_3 expand]` → training_crops + training_targets | `training.augment_crops` |
| 6 | `[tool_3 train]` → tuned_text_prompts + tuned_visual_prompts | `training.train_prompts`, stored in `Store.detector` |
| 7 | `[tool_3 evaluate]` → performance_metrics | `training.evaluate` |
| 7 | `[tool_2 translate]` → performance_view | `frontend/src/components/ResultsPanel.tsx` |

The design is saved at `design.json`. Plan: `PLAN.md`. Decisions not fixed by the design: `NOTES.md`.
