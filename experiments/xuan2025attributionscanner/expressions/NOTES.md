# NOTES — decisions the design did not determine

The design has expressions only. It has no goal, system or process descriptions, representation descriptions, references, or images. Everything below is my choice.

## Interpretation

- **What the system is for.** I read it as a visual analytics tool for finding and fixing spurious features in an image classifier. The clues were: classifier, attribution masks, slices, mosaic, annotations, "spuriousness" scores, corrupting images, and retraining.
- **Which model performs the `[model …]` steps.** `[model extract]` and `[model assign]` are done by the classifier under analysis (`classifier_1`), not by an LLM. The experiment asked me to implement every model step with `claude -p`. I did not, for these reasons:
  - Both steps are non-generative (no `~`).
  - They must return feature vectors and class predictions from the same network that `[tool_7 train]` fine-tunes into `classifier_2`.
  - An LLM cannot produce these consistently, and it would break the retrain → re-analyse loop.
  - Instead, both steps go through one swappable function, `backend/model_provider.run_model`. The requested Claude CLI provider is in `backend/llm.call_llm`: it runs `claude -p … --output-format json` with `CLAUDECODE` removed from the environment. It is not wired into any step because the design has no LLM step. There are no model prompts.
- **What `classifier_1` is and how it was trained.** It is a 4-layer CNN with global average pooling and a linear head, which makes class activation maps exact. It is pre-trained for 10 epochs (Adam, lr 2e-3) on a separate biased split and cached in `data/`.
- **Dataset (`images_1`, `labels_1`).** A synthetic, offline dataset:
  - 64×64 images of a circle, square, or triangle on a noisy background.
  - A planted spurious cue: a red patch in the top-left corner.
  - Pre-training split: 1,200 images, where the patch appears on 95% of circles and 5% of other shapes.
  - Analysis split: 450 images, where the patch appears independently of the class with p = 0.5.
  - Optionally, a folder of your own images (`DATASET_DIR`).
- **`features_1`.** Last-layer activation maps of shape C×8×8.
- **`confidences_1`.** The maximum softmax probability.
- **`attribution_masks_1` (tool_1 extract).** The class activation map for the predicted class, after ReLU, normalised to [0, 1] and upsampled bilinearly to 64×64. The mask is computed from the features plus the classifier head's weights; the expression does not list the classifier in that state.
- **`weighted_features_1` (tool_1 compose).** Activation maps pooled with the attribution mask as spatial weights, then L2-normalised.
- **`positions_1` (tool_2 translate).** t-SNE (perplexity up to 30, PCA initialisation), scaled to [0, 1]. UMAP was skipped to avoid the numba dependency.
- **`slice_memberships_1` (tool_3 assign).** k-means on the 2-D positions, with k = 10 by default and editable. My first version clustered on the weighted features. That produced non-contiguous slices with long, overlapping hulls on the mosaic, so I switched to clustering on positions, which are also in the step's input state.
- **`slice_metrics_1`.** Per slice: size, accuracy, error rate, mean confidence, majority label, majority prediction, and label distribution.
- **`slice_regions_1`.** The convex hull and centroid of each slice on the map.
- **`slice_summaries_1`.** A 2×2 PNG of the four members closest to the slice's feature centroid, each with its heatmap overlaid.
- **`mosaic_1`.** A JSON spec that the client renders as SVG:
  - points coloured grey (correct) or red (misclassified);
  - hulls coloured by error rate or by spuriousness score;
  - summary thumbnails at the centroids, pushed apart so they don't overlap, with a leader line back to each centroid.
- **`slice_table_1`.** A sortable table with a thumbnail, metrics, an error bar, the score, and the annotation tag. It is sorted by error rate (highest first) by default.
- **`slice_heatmaps_1`.** A red-to-yellow ramp blended onto the image, with alpha proportional to the mask.
- **`slice_annotations_1` record.** `{slice, verdict ∈ {core, spurious, unsure}, concept, note, revision, time}`. The verdict is validated on the server. Every assign, modify, and remove is kept in `annotation_history` and saved to `data/annotations_v{version}_k{k}.json`.
- **`spuriousness_scores_1` (tool_6 evaluate).**
  - An annotated slice scores 1 (spurious) or 0 (core). "Unsure" counts as not annotated.
  - Other slices get a Gaussian-kernel average over centroid distance on the map. The bandwidth is half the median distance between centroids. A neutral prior (value 0.5, weight e^-0.5) is added. Without that prior, one spurious annotation pushed every slice above 0.5, and retraining then corrupted everything.
  - Scores are recomputed after every save. That is when tool_6 evaluate runs, and the human modify step closes the loop.
- **`target_slices_1` (tool_7 select).** Slices annotated as spurious, plus slices whose score is at least the threshold (default 0.8, adjustable with a slider). The client previews the targets before you run it.
- **`corrupted_images_1` (tool_7 modify).** In target-slice images, pixels at or above the 80th percentile of the attribution mask are replaced with uniform RGB noise. The quantile is adjustable. Images outside the targets are unchanged.
- **`classifier_2` (tool_7 train).** A copy of the current classifier, fine-tuned on all of `images_1`, with the target slices corrupted (Adam, lr 5e-4, 8 epochs by default). Versions are kept as `classifier_1, 2, …`.
  - After training, you re-analyse with **Analyze classifier_N**. This re-runs processes 1 and 2 with the new version as the classifier input; it is not a new step.
  - Earlier versions stay selectable so you can compare them.
- **Triggers.**
  - Processes 1 and 2 run on startup and when you click **Analyze**.
  - Process 3 runs on a click.
  - Process 4 runs on a form submit.
  - Process 5 runs on a button click.
  - Annotations belong to one analysis (classifier version and k) and are not carried over to a re-clustering.

## Stack, layout, styling

- **Stack.** Python, FastAPI, uvicorn, PyTorch, scikit-learn, SciPy, Pillow, and pytest. The front end is one static page in vanilla JS and SVG, with no build step. State is held in memory, and only annotations and the cached `classifier_1` are written to disk.
- **Layout.**
  - Sticky header with the classifier version, the k input, and **Analyze**.
  - Mosaic on the left (about 60%), slice table on the right.
  - Full-width inspector: a gallery with heatmaps / images / both toggles, errors first, plus an annotation form and a score meter.
  - Full-width mitigation panel: threshold, quantile, and epochs controls, the target preview, a strip of corrupted images, the training log, and a button to analyse the new version.
- **Styling.** A light, neutral theme with blue for actions, red for errors, orange for spurious, and green for core. Images are rendered with pixelated scaling.

## Did the design remind me of a published system?

Yes. The combination of class-activation or attribution masks, a 2-D map of attribution-weighted features clustered into slices, a mosaic of slice summaries with a slice table, human core/spurious annotation, and corrupting the attributed regions before retraining reminded me of two lines of work:

- **Salient ImageNet** (Singla & Feizi, "Salient ImageNet: How to discover spurious features in deep learning?", ICLR 2022). Humans label neural features as core or spurious from heatmaps, and models are tested by adding noise to the regions those features highlight.
- Visual-analytics tools for slice discovery on image classifiers in the VIS community, which use embedding maps with clustered regions and thumbnail mosaics. Spotlight (d'Eon et al.) and Domino (Eyuboglu et al.) are slice-discovery methods in the same spirit. I don't recall a single VIS paper precisely enough to name it as the source.

Choices that came from this background knowledge rather than from the design:

- reading the whole system as spurious-correlation discovery and mitigation, including the "core / spurious / unsure" annotation vocabulary;
- corrupting the highest-attribution pixels with random noise in `[tool_7 modify]` (the Salient ImageNet approach);
- using CAM-style attribution, and pooling features weighted by attribution;
- thumbnail summaries placed on an embedding map as the "mosaic";
- the synthetic dataset with a planted corner-patch shortcut, which is a common textbook test of shortcut learning.

The score-propagation rule for `[tool_6 evaluate]`, the clustering on positions, and the layout are my own choices and are not modelled on any system.
