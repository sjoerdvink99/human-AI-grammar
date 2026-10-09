# System X — active attention guidance

![Screenshot of the rebuilt app](screenshot.webp)

An interactive system for correcting biased attention in a pretrained image classifier. It works in rounds:

1. It selects informative images with active learning.
2. It shows each selected image with its attention map.
3. You click where the classifier **should** focus (＋) or **should not** focus (－).
4. It fine-tunes the classifier with an attention-guidance loss.
5. It selects new candidates with the updated classifier.

Built from `design.json` (Human-AI grammar). The plan is in `PLAN.md`, and the decisions the design left open are in `NOTES.md`.

## Run

```bash
./run.sh                 # creates .venv with uv on first run, then serves http://localhost:8000
./run.sh --data DIR      # optional: your own images in ImageFolder layout DIR/<class>/<img>
.venv/bin/python -m pytest -q tests
```

The first start pretrains the classifier on the biased synthetic dataset (~15 s on CPU) and caches it in `runs/`.

**Demo dataset.** It contains circles, squares and triangles. Each class has a coloured corner "tag":
- In the pretraining split, the tag colour always matches the class.
- In the counterfactual test split, the tag colour is random.

The pretrained classifier relies on the tag: about 91% validation accuracy but about 36% counterfactual accuracy. When you click "not here" on the tags and "focus here" on the shapes, counterfactual accuracy goes up and "attention on spurious tag" goes down.

## Design → code

Process 1, *Active attention guidance*:

| # | Transformation | Produces | Code |
|---|---|---|---|
| — | start | `dataset_1`, `classifier_1` | `backend/dataset.py` (`make_synthetic`, `load_image_folder`), `backend/classifier.py` (`SmallCNN`, `pretrain`), `Session.__init__` in `backend/app.py` |
| 1 | `[human specify]` | `settings_1` | settings form (`renderSettings`/`readSettings` in `frontend/app.js`), `Settings` + `POST /api/round` in `backend/app.py` |
| 2 | `[tool_1 translate]` | `attention_maps_1*` | `compute_attention_maps` / `gradcam` in `backend/attention.py` |
| 3 | `[model_2 train]` | `mixture_1` | `train_mixture` in `backend/mixture.py` |
| 4 | `[model_2 evaluate]` | `scores_1*` | `evaluate_informativeness` in `backend/mixture.py` |
| 5 | `[tool_2 select]` | `candidate_views_1*` | `select_candidates` in `backend/guidance.py`; `Session.run_selection_round` assembles the views |
| 6 | `[human select]` | `positive_points_1*`, `negative_points_1*` | canvas clicks: `onCanvasClick`, `ui.annotations` in `frontend/app.js` |
| 7 | `[tool_2 extract]` | `negative_regions_1*` | `extract_negative_regions` in `backend/guidance.py`, `POST /api/guidance` |
| 8 | `[tool_2 evaluate]` | `loss_1` | `per_image_loss` / `guidance_loss_torch` in `backend/guidance.py`, `POST /api/guidance` |
| 9 | `[human specify]` | `fine_tune_request_1` | "Fine-tune classifier" / "Back to annotation" buttons → `POST /api/finetune {confirm}` |
| 10 | `[model_1 train]` | `classifier_2` → loop | `fine_tune` in `backend/classifier.py`. `POST /api/finetune` saves a checkpoint (`runs/classifier_N.pt`), records the version's metrics in the "Rounds" table, and calls `run_selection_round` again with the same `settings` (steps 2–5) |

The step bar at the top of the page shows which transformation is current.

The loop ends when you stop: you judge from the attention maps and the metrics panel whether the classifier's attention is good enough.
