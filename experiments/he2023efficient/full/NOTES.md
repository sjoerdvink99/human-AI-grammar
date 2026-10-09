# NOTES — decisions the design did not determine

The design fixes the steps, actors, representations and the loop. It has no references and no images. Everything below is my own choice.

## Deviation from the run instructions: no Claude CLI

The task said to implement every model step by calling `claude -p`. This design has two model actors:
- `model_1`: "deep neural network image classifier", operation `train`.
- `model_2`: "probabilistic model", operations `train` and `evaluate` on attention distributions.

Neither is a language model. No step is generative (no `~`). Training classifier weights and fitting a density model can't be done by prompting an LLM: the "classifier" would not exist as weights, and Grad-CAM (tool_1) needs a differentiable network. So I implemented:
- `model_1` as a PyTorch CNN;
- `model_2` as a scikit-learn Gaussian mixture.

As a result, **no step calls the Claude CLI**, and there is no prompt anywhere in the system. Adding an LLM step would have meant adding a step that is not in the design.

## Stack and libraries
- **Backend:** Python 3.12, FastAPI + uvicorn, PyTorch (CPU), scikit-learn (`GaussianMixture`, `PCA`), NumPy, Pillow.
- **Frontend:** vanilla HTML/CSS/JS, no build step, served by FastAPI. Canvas for the image views, inline SVG for the score plot.
- **Environment:** `uv` creates `.venv`. Tests use pytest + FastAPI `TestClient`.
- **State:** a single in-memory session (single user). Each classifier version is saved as a checkpoint in `runs/classifier_N.pt`, and the pretrained model is cached in `runs/pretrained-*.pt`.

## Data
- **dataset_1:** the design says "the image dataset", without naming one. I generated a synthetic, deliberately biased dataset so the app runs offline and the bias is measurable.
  - 64×64 RGB images of noisy backgrounds with a circle, square or triangle.
  - Each image has a 14×14 coloured "tag" in a random corner.
  - Splits:

    | split | size | tag colour matches class |
    |---|---|---|
    | pretrain | 1500 | 100% |
    | pool (annotatable) | 600 | 90% |
    | val | 300 | 90% |
    | test (counterfactual) | 300 | random |

  - The ground-truth tag masks are kept, but only for metrics. They are never used for guidance.
  - Optional: you can load an ImageFolder directory with `--data DIR`, split 40/40/20 into pretrain/pool/val.
- **Tabular view:** columns id, label, tag (colour + corner), tag matches label, prediction, confidence, annotated round. Paginated, 25 rows per page, with a split selector. Rows where the prediction is wrong are tinted red.
- **classifier_1** ("pretrained"): there was nothing to load, so the app pretrains a small 4-conv CNN (GAP + linear head) for 6 epochs on the pretrain split at first start.
  - Shown as numbers, not weights: validation accuracy, counterfactual accuracy, and "attention on spurious tag" (mean Grad-CAM mass inside the true tag mask on the test split).
  - A "Rounds" table lists these for every version.

## Representations → formats
- **settings:** batch_size 12, n_components 4, strategy `combined`, learning_rate 1e-3, epochs 8, guidance_weight λ 5, replay_size 16, pos_radius 9 px, neg_radius 10 px, color_tolerance 60, reuse_annotations true. The form is generated from the pydantic schema.
- **attention_maps:** Grad-CAM on the last conv layer (16×16, upsampled bilinearly to 64×64) for the **true label**, normalised to sum to 1. Shown with an inferno-like colour map, alpha ∝ √value, and a global opacity slider.
- **mixture:**
  - Features: each map → 8×8 grid of attention mass + normalised entropy (65-d) → PCA to 8-d.
  - Model: full-covariance GMM.
  - Display: one tile per component ("attention mode") with its mean attention grid, weight bar, and image count.
- **scores:** three strategies.
  - "ambiguity" = entropy of the component posterior.
  - "atypicality" = negative log-likelihood.
  - "combined" = mean of the two z-scores (the default).
  - Shown as a strip plot by component on a signed-log x scale, with the selected images highlighted.
- **candidate_views:**
  - Selection: the top scores, round-robin over mixture components so that each attention mode is covered. Images annotated in earlier rounds are excluded. The selection covers the pool split only.
  - Each card shows the image at 4× size with an attention overlay, label, prediction + confidence, score, mode and ambiguity.
- **positive/negative points:**
  - Image-pixel coordinates (floats) kept in `ui.annotations` on the client.
  - Click = the current mode. A toggle switches between "＋ focus here" and "－ not here". Shift-click or right-click always means "not here".
  - Clicking an existing point removes it. Each card has a "clear clicks" button.
- **negative_regions:** region growing from each negative click. The region holds connected pixels whose RGB distance to the clicked pixel is ≤ tolerance, limited to a disc of radius `neg_radius`. It is then dilated by 1 px, and a disc of radius 2.5 around the click is always included. Regions are drawn as red translucent masks with an outline. Positive clicks become discs of radius `pos_radius`, drawn in green.
- **loss:** for each image, the loss is the attention mass inside the negative regions, plus (1 − attention mass inside the positive discs). Each term counts only if the image has clicks of that kind. The mean over the images is shown large, and per-image values appear on each card.
- **fine_tune_request:** two buttons, "Fine-tune classifier" (confirm) and "← Back to annotation" (decline). While the loss is shown, the clicks are locked.
- **model_1 train:** Adam. Each step takes a mini-batch of 16 guided images, plus `replay_size` random pool images that only get cross-entropy. The objective is CE + λ · guidance loss, using differentiable Grad-CAM (`create_graph=True`). When reuse is on, images annotated in earlier rounds are trained on again.
- **Loop:** after fine-tuning, steps 2–5 run again automatically with the same settings, which follows "new candidates are selected using the updated classifier". The user can change the settings at any time and press "Re-select with these settings". The loop ends when the user stops. Earlier versions stay in the Rounds table and on disk, but there is no revert control, because the design has no revert step.

## Layout and interaction
- **Header:** a dark bar with a step indicator that has one chip per transformation, labelled with actor and operation, with the current step highlighted.
- **Left column (sticky):** the classifier card (metric bars and the rounds table), the dataset table, and an activity log of each transformation as it runs.
- **Main column:** four cards in process order: 1 Settings, 2 Attention modes & informativeness, 3 Annotation grid, 4 Review guidance & fine-tune.
- **Long operations** (Grad-CAM + GMM, fine-tuning) are synchronous requests behind a full-screen spinner with a message. Errors appear as a toast.
- **Look:** a light theme, an indigo accent, green for "focus" and red for "not here".

## Did the design remind me of a published system?

Yes, in general terms. The design (click-based "focus / don't focus" feedback on attention maps, a probabilistic model over attention distributions for active selection, negative clicks turned into regions, fine-tuning with an attention loss) strongly resembles the *explanatory interactive learning / attention-correction* literature:
- "Right for the Right Reasons" (Ross et al., 2017): penalising explanation mass in user-marked irrelevant regions.
- CAIPI / XIL (Teso & Kersting; Schramowski et al., 2020): interactive correction of a model's explanations, with decoy/confounded datasets.
- Grad-CAM-based guidance losses such as HINT and GAIN.

I believe there is a specific HCI/VIS paper that combines exactly these parts: GMM-based active selection of attention maps, positive/negative clicks, and region extraction. I can't name it with confidence, and I did not look it up.

Choices that came from this background knowledge rather than from the design:
- **Grad-CAM** as the "feature visualization method" (tool_1). The design does not name a method.
- **A Gaussian mixture** as the "probabilistic model". The design says only "probabilistic model"; "mixture" comes from the representation name `mixture_1`, and choosing a GMM specifically is mine.
- **The loss form:** attention mass in forbidden regions plus (1 − mass in focus regions), added to cross-entropy with weight λ. This follows the RRR/HINT pattern.
- **The synthetic dataset with a spurious corner tag**, which mirrors the "decoy" or confounded datasets (decoy-MNIST, colour patches) used in that literature, and the counterfactual test split used to show that the bias was fixed.
- **Replaying unannotated images with cross-entropy** to keep accuracy, which is a standard trick in that literature.
