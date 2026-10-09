# PLAN — System X

The design has one process, with no goal, descriptions, representation notes, references, or images. I read it as follows:
a person **debugs an image classifier's attention**. They set analysis settings. A tool renders the classifier's attention maps. A mixture model groups those maps into recurring attention patterns and scores each map. The system picks candidate views for the person to review. On those views the person clicks *positive points* (where the model should look) and *negative points* (where it should not). A tool grows the negative points into regions and computes an attention loss. The person then asks for a fine-tune, which retrains the classifier with that loss. The loop then returns to the start state with an updated classifier.

## Stack (repository was empty)

- Backend: Python 3.13, FastAPI, PyTorch on CPU (the classifier), scikit-learn (the Gaussian mixture), Pillow (rendering).
- Frontend: one static page in vanilla JS with canvas annotation and no build step. FastAPI serves it.
- Tests: pytest, which runs the whole process through the HTTP API.

## Representations

| id | role · medium | contents | file |
|---|---|---|---|
| dataset | artifact tabular | rows: `id, split, label, has_marker, pred, confidence`, plus the image tensors. A synthetic "shapes" dataset: circle versus square, with a red corner marker that correlates with the label in the training split (spurious) and is independent of it in the test split | `backend/data.py` |
| classifier | artifact numeric | a CNN with an attention-pooling head (its weights), plus a version history of metrics: train acc, test acc, conflict-set acc | `backend/classifier.py`, `backend/state.py` |
| settings | instruction record | `split, target_class, sample_size, n_components, views_per_component, selection, region_threshold, region_radius, lambda_neg, beta_pos, lr` | `backend/state.py` (`Settings`) |
| attention_maps (*) | artifact visual | one 8×8 attention map per sampled image, rendered as a heat-map overlay | `backend/tools.py` (`tool_1_translate`) |
| mixture | artifact numeric | GMM weights, means (each shown as an 8×8 map), and covariances | `backend/models.py` |
| scores (*) | evaluation numeric | per map: component, responsibility, log-likelihood | `backend/models.py` |
| candidate_views (*) | artifact visual | the selected images with their attention overlays, grouped by component | `backend/tools.py` |
| positive_points (*) / negative_points (*) | selection spatial | clicks in image pixel coordinates, one list per view | `frontend/app.js` → `/api/annotations` |
| negative_regions (*) | selection spatial | a boolean mask of 8×8 cells per view | `backend/tools.py` (`tool_2_extract`) |
| loss | evaluation numeric | attention mass inside negative regions, mass near positive points, total loss | `backend/tools.py` (`tool_2_evaluate`) |
| fine_tune_request | instruction categorical | `gentle` / `standard` / `strong` | `frontend` buttons → `/api/fine_tune_request` |

## Transformations (in process order)

| # | step | implementation |
|---|---|---|
| 1 | human specify → settings | settings form · `POST /api/settings` |
| 2 | tool_1 translate → attention_maps | `tools.tool_1_translate` · `POST /api/translate` |
| 3 | model_2 train → mixture | `models.run_model("model_2","train")` · `POST /api/mixture/train` |
| 4 | model_2 evaluate → scores | `models.run_model("model_2","evaluate")` · `POST /api/mixture/evaluate` |
| 5 | tool_2 select → candidate_views | `tools.tool_2_select` · `POST /api/select` |
| 6 | human select → positive/negative points | canvas clicks (left = positive, right or Shift-click = negative) · `POST /api/annotations` |
| 7 | tool_2 extract → negative_regions | `tools.tool_2_extract` · `POST /api/extract` |
| 8 | tool_2 evaluate → loss | `tools.tool_2_evaluate` · `POST /api/loss` |
| 9 | human specify → fine_tune_request | three buttons · `POST /api/fine_tune_request` |
| 10 | model_1 train → classifier (loop back) | `models.run_model("model_1","train")` · `POST /api/train` |

The tool and model steps 2–5 run in a chain once settings are submitted. Steps 7–8 run when the person presses "Done annotating". Every classifier version is kept, so rounds can be compared, and the person can revert to an earlier one.

## Decision on the model provider

The brief asks for every model step to call the Claude Code CLI. None of the model steps in this design are generative (none carries `~`). They are a mixture model that is trained and scored on numeric attention vectors, and the fine-tuning of a CNN classifier. An LLM cannot perform them meaningfully, so all model steps run locally, behind one swap point: `backend/models.py::run_model(actor, operation, **inputs)`. NOTES.md records this decision.

## Open choices (defaults taken)

- Dataset: synthetic, generated on start-up, so the app needs no download and has a known spurious feature to find.
- Persistence: in memory for one session. Classifier versions are kept in memory.
- Layout: a left sidebar holds the dataset table and the classifier history. The main area is a step-by-step workspace.
