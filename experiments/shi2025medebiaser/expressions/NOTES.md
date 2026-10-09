# NOTES — decisions the design did not determine

The design gives three processes as grammar expressions. It has no goal, no system or process
descriptions, no representation descriptions, no references and no images. Everything below is my
choice.

## Interpretation
- **Domain.** From the identifiers (labels table, co-occurrence, heatmaps, annotation masks, attention
  comparisons), I read the system as multi-label image classification with human steering of the
  classifier's attention.
- **Roles.** `human_1` is a *domain expert* who picks the model, annotates and decides. `human_2` is an
  *ML reviewer* who writes the technical review. Both are in one app, with a role switch in the header
  that gates the controls. There are no accounts.
- **The `[model assign]` steps.** The run instructions say to implement model steps with the Claude Code
  CLI. Here, though, the design puts `classifier_1`/`classifier_2` in the input state, and the
  refinement loop only means something if predictions come from those trained classifiers. So
  `assignLabels()` (`server/model/assign.ts`) is the single swap point, with two providers:
  - `classifier` (default): a forward pass of the trained classifier.
  - `claude` (`MODEL_PROVIDER=claude`): `callModel()` in `server/model/claude.ts` runs
    `claude -p <prompt> --output-format json --allowedTools Read`, with `CLAUDECODE` removed from the
    environment and `cwd` set to the image folder. It runs in batches of 8 images. The reply's JSON is
    validated: unknown labels are dropped, values are clamped to [0,1], and missing values count as 0.
    Heatmaps still come from the classifier, and retraining does not change Claude's predictions.
    I verified it on two images and it labelled both correctly.
- **Prompt for the claude provider.** "You are a multi-label image classifier. Labels: …. Read each of
  these PNG files … decide, for every label, the probability (0 to 1) that it is present … Answer with only a
  JSON object {"predictions": {"<file>": {"<label>": p}}}".
- **Process triggers** (the design gives none):
  - Process 2 starts automatically when training finishes. The model assign and heatmap translation
    for the new round run as part of the same job.
  - After the `human_1 evaluate` decision, the loop goes straight into a new round.
  - Process 3 is offered as a second mode ("Approve good heatmaps") inside any open round, because its
    start state equals process 2's state after the heatmaps are computed.
  - Process 3's resulting `classifier_2` becomes the current classifier and a new round starts. That
    follows the 3 → 2 connection, and it avoids adding a human approval step the design does not have.
  - The 2/3 → 1 connections (through `labels_1`) map to the "Dataset" and "Model & training" tabs,
    which stay available ("New base model…").
- **Accept vs reject.** The loop returns to a state containing `classifier_1`. *Accept* makes
  classifier_2 the next round's classifier_1. *Reject* keeps the old one. Every classifier version and
  every round (predictions, masks, metrics, review, decision) is kept.
- **One refinement per round.** After retraining, the round's masks are frozen. To try again,
  reject and start the next round.
- **Which images.** Predictions and heatmaps cover all images, and the gallery filters by split
  (default: test). Ranking and annotation use the **training split** only, because masks feed training.
  Metrics are computed on the **test split**, and validation picks the best epoch. Attention comparisons
  show the annotated images plus up to 8 test images that contain the focus label.
- **Ranking criteria** (`ranking_criterion`): false negatives, false positives, most uncertain (closest to
  threshold), highest BCE loss. Up to 40 ranked cases are shown.
- **Metrics** (`performance_metrics`): per label precision, recall, F1, accuracy and ROC-AUC, plus a macro
  average. "Before" (classifier_1) sits next to "after" (classifier_2) with deltas.
- **Attention metric.** The share of positive evidence inside the mask, shown before and after.
- **Heatmap → mask (process 3).** Upsample the evidence grid to 64×64 and keep pixels at ≥ 50% of
  the peak positive evidence.

## Model and training (libraries / algorithms)
- PyTorch was not installed, so everything is TypeScript with no ML library. The classifier
  (`server/ml/classifier.ts`) is a CAM-style patch network:
  - The image is average-pooled to 32×32 and the image's mean colour is subtracted.
  - It is cut into a 7×7 grid of 8×8 patches (stride 4).
  - Each patch goes through an optional shared ReLU hidden layer, then a per-label linear score.
  - The per-label logit is the mean patch score plus a bias, followed by a sigmoid.
  - The per-patch scores *are* the heatmap.
- **Model choices** (`model_choice`): `linear-cam`, `mlp-cam-small` (24 hidden), `mlp-cam-large` (48 hidden).
- **Training.** Hand-written backprop with Adam and BCE loss. Defaults: 40 epochs, lr 0.01, batch 16,
  60/20/20 split, seed 42, threshold 0.5. The epoch with the best validation loss is kept. When masks
  are used, the last epoch is kept instead, so the constraint is fully applied.
- **Attention loss.** For each mask, λ · Σ (1 − coverage_p) · s_p² over patches p, normalised by the
  outside area. This penalises evidence of *either sign* outside the mask, in the spirit of "right for
  the right reasons". I first tried penalising only positive evidence. The model then kept the shortcut
  by encoding it as missing negative evidence, so I switched to both signs. Defaults: λ = 2, and
  refinement fine-tunes the current classifier (`refineFrom`). Both are editable.
- **Measured on the demo data** (mlp-cam-small, 400 images): p(circle | tag but no circle) on the test
  split fell from 0.88 to about 0.3–0.4 after masking about 10 images. Test macro-F1 moves by a few
  points either way, because the test split shares the shortcut. This is the trade-off the technical
  review is meant to catch.
- Training runs in the server event loop and yields between batches. A job API with polling streams
  per-epoch losses to a floating progress card.

## Data formats
- **Built-in dataset.** Synthetic 64×64 "shapes" images with labels circle/square/triangle/cross.
  - Squares and triangles are correlated (P(triangle | square) ≈ 0.7).
  - A yellow corner tag appears in 85% of circle images and 8% of the others.
- **Upload.** PNG/JPEG files (centre-cropped and resized to 64×64) plus a CSV. The CSV is either
  `filename,labels` with `;`- or `|`-separated labels, or a wide `filename,label_a,label_b,…` table of 0/1.
- **Masks.** 64×64 binary arrays, base64-encoded. They are converted to per-patch coverage for the loss.
- **Persistence.** `data/workspace.json` (dataset labels, splits, classifier weights, rounds) and
  `data/images/*.png`. Only the latest round carries its large predictions and heatmaps in `/api/state`.
  Older rounds are fetched from `/api/rounds/:id`.

## Stack, layout, styling, interaction
- Node 20, Express 5, React 19, Vite 6, TypeScript, vitest; `pngjs` and `jpeg-js` for images, `multer`
  for uploads. No UI or chart library: charts are hand-written SVG, and heatmaps and masks use canvas.
- **Layout.** A header with three step tabs (1 · Dataset, 2 · Model & training, 3 · Analyze & refine) and
  the role switch. The refine tab has a round-history sidebar and a vertical stack of panels in
  process order: predictions & heatmaps → mode switch → rank → select → masks → results → review → decision.
- **Visual encodings.**
  - Heatmaps use a diverging overlay: warm for evidence for the label, blue (optional) for evidence
    against. Each image is normalised to its own maximum.
  - Predictions appear as per-label probability bars with a threshold tick. They turn red when wrong,
    and a table view is also available.
  - Co-occurrence is a matrix: diagonal = label counts, tooltip = conditional frequency. Label counts
    also get bars.
- **Mask editor.** Brush, box and eraser tools with an adjustable brush size and an optional heatmap
  underlay. For images without the label there is a one-click "nothing here" empty mask.
- **Approval.** Click heatmap thumbnails to toggle them (green = approved). The thumbnails are the
  training images that contain the label, sorted by confidence.
- Loading a new dataset or training a new base model asks for confirmation, because it resets
  downstream state.

## Did the design remind me of a specific published system?
It reminded me of a *family* of work rather than one system I could name with confidence:
- explanatory interactive learning and "right for the right reasons" training (Ross et al. 2017;
  Teso & Kersting 2019; Schramowski et al. 2020);
- attention-supervised CNNs such as GAIN (Li et al. 2018);
- CAM/Grad-CAM heatmaps (Zhou et al. 2016; Selvaraju et al. 2017);
- visual-analytics tools for multi-label classifiers that show label co-occurrence.

It resembles visual-analytics papers where a domain expert and an ML expert jointly steer a
multi-label medical-image classifier's attention. But I cannot point to a specific title, and I did not
look one up.

Choices that came from that background knowledge rather than from the design:
- class-activation-map heatmaps built into the architecture (CAM-style per-patch scores);
- the "right for the right reasons" penalty on evidence outside the mask, and making it penalise both
  signs;
- thresholding heatmaps at 50% of their peak to turn approved heatmaps into masks (a common CAM
  localisation heuristic);
- a demo dataset with a planted "Clever Hans" shortcut and correlated labels, so the loop has something
  real to fix;
- reading `human_2` as an ML/technical reviewer and `human_1` as a domain expert;
- showing the share of attention inside the mask as the before/after measure.
