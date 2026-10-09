# NOTES — decisions the design did not determine

The design (`design.json`) fixes the five processes, their representations and actors. It has no references and no images. Everything below is my choice.

## Model provider / LLM

- **No Claude CLI calls.** The task brief asked for every model step to call `claude -p`. In this design, though, `model` is defined as "trained convolutional neural network classifier". Its two steps (`[model extract]` features, `[model assign]` predictions and confidences) must provide internal feature maps and gradients for tool_1 (gradient-based attribution) and tool_4 (feature visualization). No step is generative (`~`), and no step involves language. A language model cannot supply CNN activations or gradients, so I implemented the model as an in-process PyTorch CNN behind one swappable class (`backend/classifier.py: Classifier.extract / assign`). This is the one place where I knowingly departed from the brief, because following it would have contradicted the design.
- CNN: 4 conv blocks (32-64-128-128 channels, BatchNorm, ReLU, max-pool), global average pooling, linear head. 64×64 RGB input, Adam with a OneCycle schedule, 8 epochs, batch 64, random horizontal flips, fixed seed. Trained from scratch on CPU in about 30 s.

## Data

- **Dataset:** the design assumes "a labeled image dataset" but names none. The default is a deterministic synthetic shapes dataset (circle, square, triangle, 64×64) with planted problems:
  - 93% of circles have a red corner tag (spurious feature)
  - 93% of triangles have a striped background (spurious feature)
  - 3% of labels are flipped (mislabeled data)
  
  This lets the workflow find something real offline. Shape size, contrast and noise were tuned so the CNN partly relies on the shortcuts (78.5% test accuracy versus ~97% without shortcuts). `DATASET_DIR` loads any ImageFolder directory instead.
- **Analysed data:** the training split is the dataset that is analysed and mitigated (`images_1`). A separate 600-image test split, with tags and stripes independent of the class, is used only to report accuracy per classifier version and per group, where a shortcut points to the wrong class. The design has no evaluation split; I added it as reporting only, not as a step.
- **Data formats:** images are `uint8 [N,64,64,3]`. Attribution masks are stored as `uint8` (×255) to save memory. Positions are normalized to [0,1]². Slice metrics are JSON rows. Annotations are `{label: core|spurious|mislabeled, note, updated}` keyed by slice id.

## Algorithms (the design names only the kind of tool)

| actor | design says | chosen |
|---|---|---|
| tool_1 extract | gradient-based attribution | Grad-CAM on the last conv layer for the predicted class, ReLU, upsampled bilinearly to 64×64, max-normalized per image |
| tool_1 compose | features weighted by attribution | spatial average of the last-layer feature maps weighted by the (downsampled, sum-normalized) Grad-CAM map, then L2-normalized |
| tool_2 translate | dimensionality reduction | UMAP, cosine metric, 20 neighbours, min_dist 0.15, fixed seed |
| tool_3 assign | clustering | KMeans on the 2-D positions, k = 16 by default (adjustable with "Re-slice"); slice ids renumbered in reading order |
| tool_5 evaluate | slice-level performance metrics | size, accuracy, error rate, error count, mean confidence, majority label, label purity, majority prediction, label distribution |
| tool_4 extract | spatial regions around clusters | convex hull of the 95% of slice points nearest the centroid, plus the centroid |
| tool_4 translate | optimization-based feature visualization | gradient ascent on a half-resolution sigmoid-parameterized image, maximizing `dot·cos²` between pooled activations and the slice's mean weighted-feature direction, with jitter, periodic blur and total-variation regularization, 160 steps. Results that collapse to a flat image are restarted from stronger noise |
| tool_5 compose | mosaic + table | the server assembles per-slice records; the client draws the summaries at slice centroids (with overlap relaxation and dashed leader lines) and a sortable table |
| tool_6 evaluate | semi-supervised label propagation | label spreading (α = 0.9) on a symmetric 4-NN graph of slice centroids in weighted-feature space; core = 0, spurious = 1; "mislabeled" is not counted as evidence; annotated slices are clamped to their label; unlabeled slices are pulled toward a 0.5 prior when evidence is weak |
| tool_7 select | slices with high spuriousness | spuriousness ≥ threshold (default 0.6) or annotated spurious; slices annotated core are never targeted |
| tool_7 modify | Gaussian noise guided by attribution masks | pixels with Grad-CAM ≥ 0.7 are replaced by Gaussian noise centred on the image's median colour, with the image's own spread. Plain mid-grey noise created a new shortcut ("noise ⇒ class") and made test accuracy worse, so I changed it |
| tool_7 train | retrain | train a new CNN from scratch with the same recipe on the training set, with corrupted images replacing originals; then rerun processes 1+2 on the new classifier (the "validation pass") |

## Triggers and state

- At server start, the app trains `classifier_1` and runs processes 1 and 2 in a background thread. The UI polls `/api/status` and shows the current step.
- Process 3 runs when a mosaic tile, region or table row is clicked.
- Process 4: `[tool_6 evaluate]` reruns automatically after every save or clear of an annotation. The loop (`[human modify]`) is the same form applied to any slice, including clearing an annotation.
- Process 5 runs on the "Mitigate & retrain" button. It is enabled only after "Preview targets", which shows target slices, the image count, and original/attribution/corrupted samples. The preview acts as the human check before committing. It is not a design step, only a view.
- Each classifier version keeps its own analysis, annotations and scores (`Analysis` in `backend/pipeline.py`). Earlier versions stay selectable, and a versions table compares test accuracies. Annotations from version n are not carried to version n+1, because slices are recomputed and ids do not correspond.
- "Re-slice" (changing k) reruns tool_3 and process 2 for the current classifier. This is an extra control, not a new step; annotations are stored per (version, k).
- Persistence: everything lives in memory; annotations are also written to `data/annotations_v{v}_k{k}.json`.

## Layout, styling, interaction

- Stack: FastAPI and uvicorn, plain HTML/CSS/JS with SVG (no build step), pytest. Installed through `uv` (`run.sh`).
- Layout is a 2×2 grid:
  - top left: slice mosaic over the projection
  - top right: slice table
  - bottom left: slice inspector with the annotation form
  - bottom right: mitigation controls, versions table and pipeline log
  
  A dark header holds the classifier-version selector, provenance and status.
- Spuriousness colour scale: blue (core) → grey (0.5) → red (spurious), used for tile borders, regions and table cells. Annotation badges: C, S, M.
- Points can be coloured by slice, by correct/wrong or by label. Summary tiles can be hidden.
- Inspector:
  - images sorted misclassified first, then by rising confidence
  - views: heatmap, raw, or side by side
  - option to show only misclassified images
  - cap of 240 thumbnails
  - jet colormap at alpha 0.5, weighted by attribution
- Annotation uses three radio "chips" (core features / spurious features / mislabeled data), an optional note (max 2000 characters), and Save / Clear.

## Verification done

- `pytest`: 7 tests pass. They walk processes 1–5 through the API on a small dataset and unit-test corruption, target selection and propagation.
- Headless-browser walkthrough of the running app, with no console errors:
  - sort the table
  - select slices from the mosaic and the table
  - annotate 6 slices; spuriousness spread correctly (e.g. unannotated circle/triangle slices got 0.83–0.90, square slices 0.08–0.10)
  - preview, then mitigate
  - classifier_2 appeared and was analysed
- Effect of annotation quality:
  - When the scripted annotator wrongly marked two clean slices spurious, their shapes got covered and test accuracy fell (78.5% → 71.8%).
  - After overriding those two to core (the process-4 loop) and retraining, classifier_3 reached 87.2%. Every shortcut group improved: 48→80%, 66→80%, 63→69%, 60→76%.

## Did the design remind me of a published system?

Yes, partly. I avoided looking anything up, as instructed.

- **Overall system:** the combination of attribution-weighted embeddings, a 2-D projection clustered into slices, a mosaic of feature-visualization images, expert core/spurious annotation, propagation of spuriousness, and noise-based retraining reminded me of recent visual-analytics work on spurious correlations in image classifiers. I cannot name a single such paper with confidence, and I did not model the UI on a remembered one.
- **tool_7** (Gaussian noise on high-attribution spurious regions, then retraining) closely matches **Core Risk Minimization from "Salient ImageNet" (Singla & Feizi)**. From that knowledge I chose noise inside the attribution mask (not blurring or cropping) and threshold-based target selection. Centring the noise on the image's own statistics came from my experiment here, not from that paper.
- **tool_4:** the regularized feature visualization (jitter, blur, TV, the `dot·cos²` direction objective) comes from my knowledge of **Olah et al., "Feature Visualization" (Distill 2017) / Lucid**.
- **tool_1:** I chose **Grad-CAM (Selvaraju et al.)** as the gradient-based attribution method because it is the standard one.
- **tool_6:** the propagation algorithm is **label spreading (Zhou et al., 2004)**.
- **tool_2 / tool_3:** UMAP and KMeans are common defaults for this kind of pipeline, not choices taken from a specific system.
- **Design-driven choices:** the mosaic placed by slice position, the metrics table for ranking, and the three annotation labels (core / spurious / mislabeled) come directly from the design text, not from memory.
