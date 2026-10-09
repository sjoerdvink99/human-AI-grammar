# NOTES — decisions the design did not determine

The design gives six process expressions and nothing else: no goal, no process descriptions, no
representation descriptions, no references, no images. Everything below is my choice.

## Overall interpretation
- Read as a visual-analytics tool for auditing an image classifier with human-defined concepts.
  `model_1` = the classifier under audit (it assigns labels *and* supplies patch embeddings),
  `model_2` = a concept extractor trained on those embeddings, `model_3` = a second classifier for comparison.
- Process triggers (none given): P1 runs on a button press; P2 runs automatically at the end of P1;
  P3 is user-driven; P4 starts automatically when the P3 `human assign` finishes and reruns after every
  P4 `human assign` (the loop, ended whenever the analyst stops judging); P5 on "Analyse concept";
  P6 on "Classify concept images with comparison model".
- Multiple concepts can exist side by side (a picker on tabs 3–5); the design does not say.

## Models and provider
- All model_1 and model_3 calls go through `call_model()` (`server/provider.py`) → `claude -p --output-format json
  --allowedTools Read --model <m>` with `CLAUDECODE` unset; images are passed as file paths read by the CLI's Read tool.
- model_1 = Claude **Sonnet**; model_3 default = **Haiku**, selectable (Haiku/Sonnet/Opus or any model id).
- **model_2 is not a Claude call.** "train" and then "evaluate" every patch needs a learned, persistent
  model; I used a class-balanced L2 logistic regression in NumPy (600 GD steps). This is a deliberate
  deviation from "every model step via the CLI": the LLM CLI cannot be trained.
- Batching: images/patches are tiled into numbered contact sheets (12 images or 36 patches per call,
  4 calls in parallel) so one CLI call covers many items. Outputs are validated (labels must be in the
  class set; vectors must have 16 numbers) with one corrective retry, else the job fails visibly.
- Embeddings are cached by PNG content hash (`data/work/embedding_cache.json`); predictions persist in `state.json`.

### Prompts (abridged)
- model_1/model_3 assign: "You are an image classifier being audited. The sheet shows N numbered tiles…
  Classify each tile into exactly one of these classes: [...]. Return {"labels": {"0": "<class>", …}}."
- model_1 extract: "You are the feature extractor of an image classifier… rate how strongly each of these
  16 visual attributes is present, 0–9 … Return {"vectors": {"0": [16 integers], …}}." Attributes: 7 colours +
  white, stripes, dots, checkerboard, brick/grid lines, curved outline, straight edge, pointed corner,
  foreground coverage. So `embeddings` are interpretable 16-d vectors scaled to 0–1, not neural activations.

## Data
- Dataset: generated synthetic set (`scripts/make_dataset.py`): 4 shape classes × 8 images, 192 px, varied
  colour, texture and background; every 4th image has a larger distractor shape of another class, and
  another has the shape mostly cropped off-frame, so model_1 makes real errors (≈84% accuracy).
- Ground truth = folder name. Any `class/*.png|jpg` folder can be used instead.
- tool_1 decompose: fixed 3×3 grid (64 px patches). No overlap, no multi-scale.
- tool_2 translate (layout): PCA to 2-D, normalised to [0,1]. (No UMAP/t-SNE, to avoid dependencies.)
- tool_3 expand: 4 augmentations per labeled patch — mirror, 90° rotation, brightness ×1.35, 75% centre zoom.
  Augmented copies inherit the patch's concept label.
- concept_labels are categorical `positive | negative`; training needs ≥1 of each (enforced in the server).
- confidence_filter record: `{min, max, onlyUnlabeled, limit}`; candidates are sorted most-uncertain first.
- patch_filter record: `{gt[], pred[], correctness: all|correct|wrong, region: [x0,y0,x1,y1] | null}`.
- P5 tool_4 select: concept_patches = patches with score ≥ threshold (slider, default 0.5).
- **tcav_scores**: real TCAV needs gradients of the class logit; the CLI classifier is a black box. I
  substitute, per class c, the share of images *predicted* c that contain the concept vs. the share of
  images *truly* c that contain it (baseline). A score above baseline means the model over-associates the concept with c.
- confusion_matrix (P5) is computed only over concept images (rows = ground truth, columns = prediction).
- other_confusion_matrix uses model_3 on the same concept images; difference = model_3 − model_1.
- comparison_model record: `{model}`.
- Text evaluations (concept_judgment, diagnosis, comparison_judgment) are free text, saved per concept;
  each concept judgment is stored with its per-candidate ✓/✗ verdicts and the round it judged.
- Earlier extractor rounds are kept (weights, scores, sample of augmented patches) and listed under
  "Training rounds" with top attribute weights; only the latest round is used for analysis.
- Persistence: JSON + PNG under `data/work/` — no database.

## Stack, layout, styling, interaction
- Backend: Python stdlib `http.server` (threaded) + Pillow + NumPy; no framework. One background job at a time,
  progress polled by the UI every 1.5 s and shown in the header (spinner, log in tooltip, errors in red).
- Frontend: single static page, vanilla JS, hand-built SVG charts; no build step.
- Layout: five tabs in workflow order — Overview (P1+P2), Patches & new concept (P3), Concept extractor (P4),
  Concept analysis (P5), Compare models (P6). Cards on a light grey background, dark header.
- Patch view: scatter, colour = ground-truth class, black ring = patch from a misclassified image, hover shows the patch
  thumbnail; drag to brush a region (feeds patch_filter.region); points outside the filter are dimmed.
- Example selection: click = positive, shift-click = negative, click again to remove; selected examples are also ringed
  green/red on the patch view.
- Scored view: same layout, colour = concept score (light grey → deep red), labeled patches ringed; histogram of
  scores under it with the confidence range shaded.
- Candidates: tiles with ✓ / ✗ buttons; "Add judged patches to training set & retrain" closes the loop.
- Analysis view: gallery of concept images with yellow boxes on the concept patches, misclassifications in red;
  TCAV-style bars (class colour = predicted, grey = baseline); confusion heatmap (blue).
- Comparison view: model_1 and model_3 matrices with accuracy, plus a diverging difference matrix where
  green = model_3 better (more on the diagonal, fewer off it), red = worse.
- Model summary (P2): grouped bars of precision/recall/F1 per class + accuracy + metrics table.

## Verification
- `python3 -m unittest discover tests` — 6 tests pass.
- All six processes were run end to end against the real CLI through the HTTP API (P1 ≈ 30 s;
  P4 round ≈ 8 s; P6 ≈ 5 s), and `scripts/smoke_ui.mjs` clicks through every tab with no page errors.

## Did the design remind me of a published system?
Yes. The combination — image patches embedded by the target model and laid out in 2-D, the user
picking example patches and naming a concept, data augmentation, training a lightweight concept
extractor in an active-learning loop with confidence-filtered candidates, then TCAV scores, a
confusion matrix over concept-containing images, and comparison against another model — strongly
matches **ConceptExtract** (Zhao et al., "Human-in-the-loop extraction of interpretable concepts in deep
learning models", IEEE VIS 2021), with TCAV (Kim et al., 2018) as the scoring method it cites.

Choices that came from that knowledge rather than from the design:
- Interpreting the whole application as a classifier-auditing VA tool and naming `tcav_scores`'s meaning; the TCAV-style score's role (concept-to-class association) comes from TCAV, although my formula is a black-box substitute.
- That model_1's "extract" produces the classifier's own patch representation (in ConceptExtract, intermediate-layer activations) and that model_2 is a small separate classifier trained on it.
- Sorting candidates by uncertainty (active learning) and showing a score histogram with a range filter.
- That the P5 confusion matrix is restricted to images containing the concept, and that model comparison is done on those images.
- The tab structure loosely follows that system's views (image patch view, concept extractor training view, model evaluation view).
- Not from that system: using an LLM as the classifier, the 16 named-attribute embedding, the synthetic shapes dataset, PCA layout, and all visual styling.
