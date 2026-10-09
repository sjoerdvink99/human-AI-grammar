# NOTES: decisions the design did not determine

The design gives one process expression. It has no name beyond "System X", no goal, no description, no representation descriptions, no references, and no images. Everything below is my choice.

## Interpretation

- **Domain.** I read `attention_maps`, `positive_points` / `negative_points` (spatial), and `loss` → `fine_tune_request` → `model_1 train` together as: *human-guided correction of where an image classifier attends*. The classifier is `model_1`. Its weights are `classifier_1` (artifact numeric).
- **model_2.** A Gaussian mixture model (scikit-learn, diagonal covariance, `n_init=3`) fitted to the flattened 8×8 attention maps. `mixture_1` holds its weights, means, and variances. "model_2 evaluate" scores each map by its most likely component, the responsibility, and its log-likelihood.
- **tool_1 translate.** This runs the classifier on a sample of the dataset and renders each attention map as a heat-map blended over the image. "Translate" here means numeric attention to a visual.
- **tool_2 select.** It picks candidate views from the scores. Two strategies are available as a setting. *Representative* (the default) takes the top-n maps per component by log-likelihood, so every attention pattern gets reviewed. *Atypical* takes the lowest-likelihood maps overall.
- **tool_2 extract.** Each negative point becomes a region: a 4-connected flood-fill on the 8×8 attention grid from the clicked cell. The fill covers cells with attention of at least `region_threshold` × the map's maximum, and also at least twice uniform attention. That floor exists because without it a click on a diffuse map flooded the whole image; I found this while testing. The region can then be dilated. Positive points stay points. For the loss they are expanded to a `positive_radius` neighbourhood, and a cell the human marked positive is never part of a negative region.
- **tool_2 evaluate → loss_1.** The loss is computed per annotated view as `λ·(attention mass in negative regions) − β·log(attention mass near positive points)`, then averaged. It is shown with its two parts.
- **fine_tune_request_1 (categorical).** The three values are `gentle` / `standard` / `strong`, which set 1 / 2 / 4 epochs and scale λ by 0.5 / 1 / 2. A separate **Discard annotations** button ends the round without training. This escape hatch is not in the design; it only resets to the start state.
- **model_1 train.** It fine-tunes a copy of the classifier with Adam. The loss is cross-entropy on the full training split plus the attention loss on the annotated views, added at every step. The result becomes a new classifier version, and the process returns to the start state, as in the expression's loop.
- **State carried forward.** Following the expression, the server drops `attention_maps`, `mixture`, and `scores` once `candidate_views` exist, and drops the annotations and regions once `loss` exists (it keeps them for training). The UI keeps a read-only, collapsed copy of the last analysis so the person can see why the views were chosen. `settings` persists into the next round as the form's defaults.
- **Loop / versions.** Every classifier version is kept in memory with its metrics. The sidebar compares them with small bars, and **use** reverts to an earlier one. Revert is my addition, following the guidance to keep earlier versions when rounds are compared.

## Model provider (deviation from the brief)

The brief asked for every model step to call the Claude Code CLI (`claude -p --output-format json`). In this design, the model steps are `model_2 train`, `model_2 evaluate`, and `model_1 train`. None of them is generative (no `~`). They are numeric learned models: fitting and scoring a mixture over attention vectors, and gradient fine-tuning of a CNN. An LLM called through a CLI cannot perform these steps meaningfully. So all three run locally, behind one swap point: `backend/models.py::run_model(actor, operation, **inputs)`, with a `PROVIDERS` table. **No Claude CLI call exists in this implementation.** If a language step is added to the design later, a CLI-backed provider would be registered in that same table.

## Data

- **Dataset (tabular).** It is synthetic and generated at start-up (`backend/data.py`): 2000 training and 600 test images, 32×32 RGB. Classes are horizontal bar versus vertical bar, in random colours, positions, and lengths, on a noisy background. A 7×7 red marker in the top-left corner co-occurs with "vertical" 95% of the time in the training split and is independent of the label in the test split. The "conflict" subset is the set of test images where the marker contradicts the training correlation.
  - I first tried circle versus square. The small CNN could not learn that shape difference quickly enough even without the shortcut, so I switched to bars.
  - There is no upload of a user's own dataset or model.
- **Table columns.** `id, split, label, has_marker, pred, confidence`. Errors are shown in red, with split and errors-only filters and 14 rows per page.
- **Classifier.** Three 3×3 conv layers with two max-pools produce an 8×8×32 feature map. A 1×1 conv scorer is softmaxed over the 64 cells, giving the attention map. Attention-weighted pooling feeds a linear head. Because the prediction is pooled through the attention, the map shown is the attention the model actually uses. It is pre-trained for 4 epochs at start-up.
- **Metrics per version.** Train, test, and conflict accuracy, plus "attention on marker": the mean attention mass in the top-left 2×2 cells on test images that carry the marker. This last one is a diagnostic only possible because the dataset is synthetic.
- **Persistence.** One in-memory session. A server restart starts over, and the process is deterministic given the seeds.

## Defaults (settings_1 fields)

`split=train, target_class=all, sample_size=300, n_components=4, views_per_component=3, selection=representative, region_threshold=0.4, region_dilation=0, positive_radius=1, lambda_neg=5, beta_pos=0.5, lr=3e-3`. All are validated with bounds in `state.Settings`, and out-of-order calls return HTTP 409.

## UI / interaction

- **Layout.** A sticky header carries a 10-step stepper; human steps are marked 👤. The left sidebar shows the classifier (metric bars and version history) and the dataset table. The main column holds one card per step group: Settings → Analysis (2–5) → Annotate (6) → Regions & loss (7–8) → Fine-tune (9–10) → Round result.
- **Chaining.** Tool and model steps run automatically in a chain, with a progress line per step. "Analyze attention" runs 1→5, "Done annotating" runs 6→8, and a fine-tune button runs 9→10.
- **Annotation.** Each candidate view is drawn on a 160 px canvas, with views grouped by mixture component and colour-coded. Left click adds a positive point (green dot). Right-click or Shift-click adds a negative point (red ×). There is also a click-mode menu, an overlay-opacity slider, and a per-view **clear** button. Points are stored in 32-px image coordinates.
- **Regions view.** Negative regions are filled red cells and the positive neighbourhood is drawn as green cell outlines, with per-view attention masses shown.
- **Round result.** A before/after table with deltas.
- **Styling.** Plain CSS with system fonts, white cards on an off-white background, and one blue accent. Green marks positive and red marks negative. A 10-colour palette distinguishes components. The heat-map ramp resembles inferno, and diffuse maps are rendered faint rather than normalised to full intensity.
- **Libraries.** FastAPI and uvicorn, PyTorch (CPU), scikit-learn, Pillow, and pydantic. The frontend is vanilla JS and canvas with no build step. Tests use pytest with FastAPI's TestClient. The end-to-end browser walkthrough during development used Playwright (not a project dependency).

## Verification

`pytest` gives 3 passed. The tests cover the whole process through the API, including the loop and revert, plus input validation and the region-growing guard. I also drove the UI in headless Chromium through two rounds with no JS errors.

In one walkthrough, with scripted and fairly careless clicks (a negative at the corner and a positive at the image centre on all 12 views), the Standard fine-tune changed the metrics as follows:

| metric | before | after |
|---|---|---|
| marker attention | 85.6% | 0.0% |
| test accuracy | 49.3% | 66–77% (varies by run) |
| conflict accuracy | 0% | 34–55% |

With accurate points, or the Strong setting, conflict accuracy reached 97–100% in offline runs.

## Did the design remind me of a published system?

Yes, partly, as a family rather than one exact system.

- **Human-guided attention or explanation correction.** "Right for the Right Reasons" (Ross et al., 2017) penalises input gradients in regions a human marks as irrelevant. Explanatory interactive learning (XIL; Teso & Kersting 2019, and Schramowski et al. 2020, "Making deep neural networks right for the right scientific reasons") has a human review explanations and give feedback that becomes an extra loss term. A Grad-CAM-style "attention" map is the usual visual. The steps `negative_points → negative_regions → loss → fine-tune` match this family closely.
- **A mixture model over attention maps used to choose which examples to show.** This reminded me of work that clusters explanations or saliency maps to summarise model behaviour, such as Spectral Relevance Analysis (SpRAy, Lapuschkin et al., 2019), applied to Clever-Hans shortcuts, and interactive tools that group attention patterns for review. I do not recall a specific paper that uses a GMM over attention maps exactly as here, so I cannot name the exact source system.

Choices that came from that background knowledge rather than from the design:

- The negative-region penalty plus a positive-region reward as the loss form, added to cross-entropy (RRR/XIL-style).
- A synthetic dataset with a planted "Clever-Hans" shortcut (a corner marker), and the conflict-set metric that exposes it.
- Treating the mixture as a way to surface distinct attention *patterns*, with one representative group per component, which is SpRAy-like.
- Calling the visual "attention maps" and using a heat-map overlay, as in Grad-CAM.

Everything else, including the GMM specifically, flood-fill region growing, the three fine-tune intensities, the layout, and the defaults, was my own choice to make the expression concrete.
