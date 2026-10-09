# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below about *contents* is inferred from the structure (roles, media, operations) and is
recorded as an assumption. Defaults were taken without waiting for confirmation, as instructed.

## Interpretation

An interactive image-classification workbench with explanation-guided refinement:

* **Process 1 – Data & setup.** Load an image collection (r1) with a metadata table (r2); profile
  the table (r3) and chart it (r4); the user picks the label column (r5) and a training config (r6);
  the images are split into train/validation/test (r7/r8/r9); a first model (r10_1) is trained.
* **Process 2 – Diagnose & refine (loop).** The model labels the validation images (r11) with
  evidence regions, rendered as saliency overlays (r12). The user clicks a confusion-matrix cell
  (r13 true class, r14 predicted class); the matching images are ranked (r15); the user picks
  images (r16) and draws the regions that *should* matter (r17); the model is retrained (r10_2),
  re-applied (r18), scored (r19) and charted (r20). A second person (reviewer) writes feedback
  (r21); the first user then accepts or reverts the refinement and the round restarts.
* **Process 3 – Approve explanations.** From the saliency gallery (r12) the user selects the
  explanations that look right (r22); they are converted to region masks (r23) and used to retrain
  (r10_2), after which Process 2 starts again.

## Representations

| id | type | contents (assumed) | file |
|---|---|---|---|
| images (r1) | artifact visual* | uploaded image files | `backend/state.py` (`images`) |
| metadata (r2) | artifact tabular | CSV with a `filename` column plus attribute columns | `backend/state.py` (`metadata`) |
| profile (r3) | artifact tabular | per column: type, #unique, missing, value counts | `backend/tools.py::extract_profile` |
| profile_charts (r4) | artifact visual | bar charts per column | `frontend/app.js::renderProfileCharts` |
| target (r5) | selection categorical | chosen label column | `state.target` |
| config (r6) | instruction record | task description, split ratios, seed, grid size, annotation weight | `state.config` |
| train/val/test sets (r7,r8,r9) | artifact visual* | stratified image subsets | `tools.decompose_split` |
| model (r10) | artifact numeric | class priors + per-class G×G evidence-attention grids; versioned | `tools.train_model`, `state.models` |
| predictions (r11) | label tabular | per val image: predicted label, confidence, evidence cells | `model_assign.assign_labels` |
| saliency (r12) | artifact visual* | image + evidence heat overlay PNGs | `tools.render_overlays` |
| true_class (r13), pred_class (r14) | selection categorical | confusion-matrix cell | `frontend` |
| ranked (r15) | artifact tabular | images in the cell sorted by confidence | `tools.rank_cell` |
| picked (r16) | selection visual* | images chosen for annotation | `frontend` |
| annotations (r17) | instruction spatial* | rectangles (normalised) per picked image | `frontend` canvas → `state.annotations` |
| new_predictions (r18) | label tabular | as r11, with refined model | `model_assign.assign_labels` |
| metrics (r19) | evaluation tabular | accuracy, macro-F1, per-class recall, evidence alignment | `tools.evaluate` |
| metric_views (r20) | artifact visual* | metric chart + refreshed saliency overlays | `frontend` + `tools.render_overlays` |
| review (r21) | evaluation language | reviewer's written feedback | `/review.html` |
| approved (r22) | selection visual* | saliency maps marked correct | `frontend` |
| approved_masks (r23) | instruction spatial* | evidence cells → masks | `tools.saliency_to_masks` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | tool extract | `tools.extract_profile` (`POST /api/dataset`) |
| 1 | tool translate | `app.js::renderProfileCharts` (SVG bars) |
| 1 | human select | target dropdown |
| 1 | human specify | config form |
| 1 | tool decompose | `tools.decompose_split` (`POST /api/setup`) |
| 1 | tool train | `tools.train_model` (`POST /api/setup`) |
| 2 | model assign | `model_assign.assign_labels` → `model_provider.call_model` (Claude CLI) |
| 2 | tool translate | `tools.render_overlays` |
| 2 | human select | confusion-matrix cell click |
| 2 | tool rank | `tools.rank_cell` |
| 2 | human select | checkboxes in ranked table |
| 2 | human specify | rectangle drawing on canvas |
| 2 | tool train | `tools.train_model` with annotations |
| 2 | model assign | `assign_labels` with refined model |
| 2 | tool evaluate | `tools.evaluate` |
| 2 | tool translate | metric chart + overlays |
| 2 | human_2 evaluate | reviewer page textarea |
| 2 | human_1 evaluate | Accept / Revert buttons → next round |
| 3 | human select | approve toggles on saliency gallery |
| 3 | tool translate | `tools.saliency_to_masks` |
| 3 | tool train | `tools.train_model` |

## Open choices and defaults taken

* Stack: Python FastAPI backend, vanilla HTML/JS frontend (no build step), pytest.
* Model provider: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed) behind
  `backend/model_provider.py::call_model`; a `mock` provider exists for tests only.
* "Training" is a deterministic numeric fit (class priors + attention grids) whose output is fed into
  the model's prompt, so retraining changes the model's behaviour.
* Persistence: single project, JSON + files under `data/`.
* Sample dataset generated locally (shapes with distractors) so the app runs without uploads.
* Layout: one page with numbered sections; reviewer gets a separate page.
