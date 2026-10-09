# PLAN — System X (active attention guidance)

Design: `design.json` (1 process, 10 transformations, 1 loop). It has no references and no images.

## Stack (repository was empty)

- **Backend**: Python 3.12 + FastAPI + PyTorch (CPU) + scikit-learn (GaussianMixture, PCA) + Pillow. Venv in `.venv` (uv).
- **Frontend**: one static page (vanilla HTML/CSS/JS), served by FastAPI. No build step.
- **State**: in-memory session on the server. Classifier checkpoints for each round go to `runs/`, so earlier rounds can be compared.

### Model steps and the Claude CLI

The task asks for every model step to call `claude -p`. In this design, both model actors are numeric learners, not language models:
- `model_1` is a deep neural network image classifier.
- `model_2` is a probabilistic model fitted to attention distributions.

No step is generative (no `~`). Their operations (`train` and `evaluate`) need weight updates and density estimation, which an LLM cannot do. **Decision:** implement model_1 as a PyTorch CNN and model_2 as a scikit-learn GMM. Do not route these steps through the Claude CLI. This is recorded as a deviation in NOTES.md.

## Representations

| id | grammar type | contents | file |
|---|---|---|---|
| dataset | artifact tabular | image pool + table rows (id, label, split, spurious-tag corner, prediction, annotated round) | `backend/dataset.py` |
| classifier | artifact numeric | CNN weights + version + metrics (val acc, counterfactual acc, attention-on-tag) | `backend/classifier.py` |
| settings | instruction record | batch_size, n_components, strategy, lr, epochs, guidance_weight λ, pos_radius, neg_radius, color_tolerance, replay_size | `backend/app.py` (`Settings`), settings form |
| attention_maps | artifact visual* | Grad-CAM map for every pool image (64×64, normalised) | `backend/attention.py` |
| mixture | artifact numeric | GMM over PCA-reduced 8×8 attention grids: weights, mean maps | `backend/mixture.py` |
| scores | evaluation numeric* | informativeness score per pool image | `backend/mixture.py` |
| candidate_views | artifact visual* | the selected images with attention overlays | `backend/guidance.py`, candidate grid |
| positive_points | selection spatial* | clicks for "focus here" | frontend `state.annotations` |
| negative_points | selection spatial* | clicks for "don't focus here" | frontend `state.annotations` |
| negative_regions | selection spatial* | masks grown from negative clicks (colour-similar connected region within a radius) | `backend/guidance.py` |
| loss | evaluation numeric | attention-guidance loss for each image and in total | `backend/guidance.py` |
| fine_tune_request | instruction categorical | confirm / discard | "Fine-tune" / "Back to annotation" buttons |

## Transformations (process order)

| # | step | implementation | file |
|---|---|---|---|
| 1 | human specify → settings | settings form, `POST /api/round` | `frontend/app.js`, `backend/app.py` |
| 2 | tool_1 translate → attention_maps | `compute_attention_maps` (Grad-CAM) | `backend/attention.py` |
| 3 | model_2 train → mixture | `train_mixture` | `backend/mixture.py` |
| 4 | model_2 evaluate → scores | `evaluate_informativeness` | `backend/mixture.py` |
| 5 | tool_2 select → candidate_views | `select_candidates` | `backend/guidance.py` |
| 6 | human select → positive/negative points | click annotation on canvases | `frontend/app.js` |
| 7 | tool_2 extract → negative_regions | `extract_negative_regions`, `POST /api/guidance` | `backend/guidance.py` |
| 8 | tool_2 evaluate → loss | `attention_guidance_loss` | `backend/guidance.py` |
| 9 | human specify → fine_tune_request | confirm buttons | `frontend/app.js` |
| 10 | model_1 train → classifier_2 (loop) | `fine_tune`, `POST /api/finetune`, which then starts steps 2–5 again with the same settings | `backend/classifier.py`, `backend/app.py` |

## Open choices (defaults taken)

- **Dataset**: a synthetic, deliberately biased "shapes" dataset (circle/square/triangle). Each class is paired with a coloured corner tag, which is the spurious feature. Loading your own folder (`--data DIR`, ImageFolder layout) is optional.
- **Pretrained classifier**: a small CNN, pretrained at first start on a split where the tag is 100% correlated with the class. Cached in `runs/`.
- **Layout**: a left column with the classifier panel (metrics bars + history) and the dataset table. The main column has a step bar, the settings form, the candidate grid, and the loss/confirm panel.
- **Persistence**: in memory, plus checkpoints for each round.
