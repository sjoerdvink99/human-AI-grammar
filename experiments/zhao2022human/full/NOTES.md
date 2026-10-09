# NOTES — decisions the design did not determine

## Stack and libraries
- Node 20 + Express + TypeScript (run with `tsx`); React 18 + Vite on the client; plain CSS; hand-written SVG charts (no chart library).
- `sharp` for all image work (dataset rendering, patch cutting, crops, augmentations, contact sheets); `zod` to validate model output.
- Own exact t-SNE implementation (`server/tools/layout.ts`) rather than a package; `playwright` only as a dev dependency for the UI walkthrough script.
- Persistence: a single `data/state.json` plus a model-reply cache in `data/cache/` (keyed by SHA-256 of model id, prompt and image bytes). No database.
- Long model steps run as a single background "job" on the server; the client polls `/api/job` every 1.5 s and shows a progress bar. Only one job at a time.

## Model steps (no API key → Claude Code CLI)
- One provider function, `callModel()` in `server/model.ts`: `claude -p <prompt> --output-format json --model <m> --allowedTools Read --add-dir <image dir>`, `CLAUDECODE` removed from the environment, 5-minute timeout, JSON extracted from the `result` field, validated with zod plus a semantic check, retried once with the error appended, then cached.
- **model_1 (task model)** = Claude `sonnet` by default, selectable in the header.
  - `assign`: images are packed 12 at a time into a numbered contact sheet (4 columns, 160 px cells, white number tags); the model returns `{"predictions":[{"index","label"}]}`; labels must be one of the dataset classes (enforced in validation). The prompt tells it the class is the main object's shape. That fits the synthetic dataset; replace this wording for other datasets.
  - `extract`: an LLM exposes no layer activations, so an "embedding" is the model's 0–9 rating of each of a fixed list of visual attributes, scaled to 0..1. The design's "selected model layer" became a choice of attribute set: `low` (13 colour/texture attributes), `high` (8 shape/part attributes), `all` (21, default). 25 patches per contact sheet (5 columns, 112 px cells), up to 4 calls in parallel.
- **model_2 (concept classifier)**: a single linear layer + sigmoid over the embedding, not a CNN. `train` is done by Claude (`sonnet`): it receives the labeled augmented vectors as `label | features` rows and returns weights, bias and a one-sentence note. As the design requires, the concept name is **not** in that prompt, because it is not in the state before `[model_2 train]`. Weights must have the right length and |w| ≤ 100; training accuracy is computed locally and shown. `evaluate` is the forward pass of those weights over every patch embedding, which runs locally, so no Claude call. This is the one model step that does not call the CLI: running a trained classifier's own weights is its inference, and asking an LLM to do the dot products would only add noise.
- **model_3 (comparison model)** = the same classification prompt with a different Claude model (`haiku`, `sonnet`, `opus`) picked from a menu. That menu is the `comparison_model` record.

## Data and representations
- No dataset was given. `npm run gen-data` renders 54 synthetic 128×128 images, 18 each of circle, square and triangle, on six background types: plain, stripes, dots, checkerboard, gradient, grass. Every third image is a "hard case": tiny, low-contrast, partly cut off by the border, a squashed ellipse, a rounded or diamond square, or a flat or inverted triangle. These give the task model some errors to diagnose (sonnet scored 96%: two low-contrast squares predicted as circles).
- Only image classification is implemented. The design mentions semantic segmentation, but none of its steps needs it.
- Patches: a regular 3×3 grid per image (486 patches). No super-pixels.
- Ground truth comes from the folder name. Any `data/images/<class>/*.png` dataset works.
- `concept_labels`: positive / negative. `labeled_patches` carry an optional crop rectangle in patch-relative fractions. A cropped patch is re-cut and upscaled to patch size before augmentation.
- Augmentations (tool_3): original, horizontal flip, 90° rotation, 1.4× zoom-crop, hue shift +25°, brightness ×1.25. That gives 6 copies per labeled patch.
- `concept_scores` are kept for the latest round only. Earlier rounds keep their labels, extractor weights, training accuracy, augmented count and judgment, shown as a round-history table. Retraining clears the saved diagnosis, because the extractor changed.
- `concept_patches`: patches with score ≥ threshold (default 0.7), at most N (default 40), highest first. Both values are editable.
- **TCAV**: Claude has no gradients, so tool_4 fits a softmax-regression surrogate of the task model's head. It maps image-level activations (mean of the image's patch embeddings) to model_1's predicted labels. The CAV is the concept extractor's weight vector. TCAV_k is the fraction of images predicted as k for which ∂log p_k/∂a · CAV > 0. This uses all images, grouped by predicted class (standard TCAV), not only the concept images. The confusion matrix uses the concept images only.
- `difference_matrix` = comparison model − task model, cell by cell. Colour shows "better/worse": blue means more correct on the diagonal or fewer errors off it.

## Layout and interaction
- Three columns. Left: model performance (accuracy, recall and precision bars, confusion matrix, table). Centre: patch grid. Right: three numbered tabs, Concept → Diagnose → Compare. The header holds the task-model and layer pickers and a "Load model & preprocess" button. Process 2 runs whenever predictions exist ("when a task model is loaded").
- Patch grid: t-SNE (perplexity 30, 600 iterations, seeded), then a greedy snap of each point to the nearest free cell of a grid with about 15% slack. Points far from the centre are placed first. Cell size adapts to the column count (18–40 px).
- Overlays (inset border colour): prediction correct / wrong, true class, predicted class, concept score (yellow → purple). Filters: true class, predicted class, and any / correct / wrong. Filtered-out patches are dimmed to 12% and cannot be selected.
- Selection: click toggles one patch; dragging a rectangle adds every visible patch inside it; Alt-drag removes. Hovering shows the source image, its labels and the concept score.
- Labeling: "+ Label selected positive" / "− Label selected negative". The first labeling creates the concept, which needs a name. Labeled items appear in Positive and Negative strips with crop (✂, positives only), flip-label (⇄) and remove (×) buttons. Cropping uses a modal where you drag a rectangle.
- Active-learning review: a score histogram that highlights the confidence range, min/max sliders, and presets (High ≥ 0.8, Uncertain 0.35–0.65, Low ≤ 0.2). Candidates are outlined with dashes in the grid and listed (top 60 by score) with +/− toggles. A judgment textarea is saved per round. "Retrain" closes the loop.
- The Diagnose tab shows the top concept patches, a gallery of concept images (red border = misclassified), accuracy on them compared with overall accuracy, TCAV bars, the confusion matrix, and a diagnosis textarea.
- The Compare tab shows a model menu and one card per comparison: accuracy bars for both models, both confusion matrices plus the difference matrix, per-class recall difference, a gallery of images where the two models disagree, and a judgment textarea. Earlier comparisons stay listed.

## Verification performed
- `npm run build` (tsc + vite) and `npm test` (8 unit tests for the tools) pass.
- Every process was run against the real CLI: preprocess (54 images, 486 patches); a "stripes" concept (training accuracy 100%, 69 patches > 0.5); a second round with a crop and three added negatives (round history kept); diagnosis (6 concept images, TCAV circle 0 / square 0.69 / triangle 1.0); comparison with haiku.
- `scripts/ui-walkthrough.mjs` ran the process 3 human steps in headless Chromium: filter, drag-select, name, label, crop.

## Did the design remind me of a published system?
Yes. It closely matches **ConceptExtract** (Zhao et al., "Human-in-the-loop Extraction of Interpretable Concepts in Deep Learning Models", IEEE VIS 2021 / TVCG 2022). That system has image patches in a t-SNE grid, active-learning concept classifiers trained on patch activations with augmentation, TCAV and confusion-matrix diagnosis, and model comparison. I did not look it up. Choices that came from my memory of it rather than from the design:
- Splitting the screen into a performance summary, a patch-embedding view and a concept-extraction panel, and showing concept confidence on the patch view as an overlay with a histogram and range filter.
- Making the concept classifier a small model over task-model activations, rather than over raw pixels, with augmentation before training. The design says "convolutional neural network" for model_2; I used a linear head, closer to my memory of a small network on activations than to the literal wording.
- Using the trained concept classifier's weights as the TCAV concept direction.
- The "uncertain" preset for picking informative examples (classic uncertainty sampling, as in the paper's active learning).

The rest (the Claude-as-feature-extractor attribute "layers", the softmax surrogate for TCAV gradients, the synthetic shapes dataset, the 3×3 patches, and all the styling) are my own choices, made for an LLM-only setting.
