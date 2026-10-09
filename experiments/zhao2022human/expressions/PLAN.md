# PLAN — System X (concept-based visual analysis of an image classifier)

The design has no goal, descriptions, representation notes, references or images. Read from the
expressions alone, it describes a tool for analysing an image classifier (`model_1`) through
user-defined visual *concepts*: images are classified and cut into patches, patches are embedded and
laid out, the analyst builds a concept from example patches, a small concept extractor (`model_2`) is
trained and refined in a loop, and the concept is then used to inspect the classifier's errors and
compare it with a second classifier (`model_3`).

## Stack (repository was empty)

- Backend: Python 3 standard library `http.server` + Pillow + NumPy (both already installed; no other installs).
- Frontend: one static page, plain HTML/CSS/JS with SVG charts (no build step).
- Model provider: one function `call_model(role, prompt, images, schema_hint)` in `server/provider.py`
  that shells out to `claude -p --output-format json` with `CLAUDECODE` removed. Swap providers there.
- Persistence: JSON + PNG files under `data/` (cache of model outputs so restarts are cheap).

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| images | `Image[]` | dataset images (PNG) | `server/dataset.py` |
| ground_truth_labels | `str[]` per image | class from folder name | `server/dataset.py` |
| predicted_labels | `str[]` per image | class chosen by model_1 | `server/pipeline.py` |
| patches | `Patch[]` | 3×3 grid crops of each image, id, image id, box | `server/pipeline.py` |
| embeddings | `float[16][]` per patch | model_1 attribute vector (fixed 16 visual attributes, 0–1) | `server/pipeline.py` |
| layout | `[x,y][]` | 2-D PCA projection of embeddings | `server/analysis.py` |
| patch_view | SVG scatter | patches as points coloured by class, thumbnails on hover | `web/app.js` |
| model_metrics | table | accuracy, per-class precision/recall/F1/support | `server/analysis.py` |
| model_summary | bar chart | per-class metrics | `web/app.js` |
| patch_filter | record | {gt classes, predicted classes, correctness, brushed region} | `web/app.js` |
| filtered_patches | selection* | patch ids matching filter | `server/analysis.py` |
| selected_examples | selection* | patch ids clicked by the analyst | `web/app.js` |
| concept_name | text | concept name | `web/app.js` / `server/state` |
| labeled_patches + concept_labels | patch ids + `positive|negative` | training set | `server/concepts.py` |
| augmented_patches | Image[] | flips/rotations/brightness/crop variants of labeled patches | `server/concepts.py` |
| augmented_embeddings | float[16][] | model_1 embeddings of augmented patches | `server/pipeline.py` |
| concept_extractor | weights + bias | logistic regression over embeddings (model_2) | `server/concepts.py` |
| concept_scores | float per patch | P(concept) for every patch | `server/concepts.py` |
| scored_view | SVG scatter | layout coloured by concept score + histogram | `web/app.js` |
| confidence_filter | record | {min, max score, only unlabeled} | `web/app.js` |
| candidate_patches | selection* | patches in confidence range | `server/concepts.py` |
| concept_judgment | text + per-patch ✓/✗ | analyst verdict on candidates | `web/app.js` |
| concept_patches | selection* | patches with score ≥ threshold | `server/analysis.py` |
| concept_images | images* | images containing ≥1 concept patch | `server/analysis.py` |
| tcav_scores | float per class | concept sensitivity per class (see NOTES) | `server/analysis.py` |
| confusion_matrix | table | GT×pred over concept images | `server/analysis.py` |
| analysis_view | view | concept image gallery + TCAV bars + matrix | `web/app.js` |
| diagnosis | text | analyst diagnosis | `server/state` |
| comparison_model | record | {model: haiku|sonnet|opus, instructions} | `web/app.js` |
| comparison_predictions | labels | model_3 labels for concept images | `server/pipeline.py` |
| other_confusion_matrix, difference_matrix | tables | model_3 matrix, model_3 − model_1 | `server/analysis.py` |
| comparison_view | view | three heatmaps | `web/app.js` |
| comparison_judgment | text | analyst verdict | `server/state` |

## Transformations (process order)

| # | actor op | implementation |
| --- | --- | --- |
| P1 | model_1 assign | `pipeline.classify_images` (Claude, contact sheet of images, label from class set) |
| P1 | tool_1 decompose | `pipeline.make_patches` |
| P1 | model_1 extract | `pipeline.embed_patches` (Claude, contact sheet → 16-attribute vectors) |
| P1 | tool_2 translate | `analysis.pca_layout` |
| P1 | tool_2 compose | `renderPatchView` (web) |
| P2 | tool_4 evaluate | `analysis.model_metrics` |
| P2 | tool_2 translate | `renderModelSummary` (web) |
| P3 | human specify | filter panel + brush on patch view |
| P3 | tool_2 select | `analysis.filter_patches` (`/api/filter`) |
| P3 | human select | click patches in filtered grid |
| P3 | human specify | concept name field |
| P3 | human assign | positive/negative toggle + "Create concept" (`/api/concept/assign`) |
| P4 | tool_3 expand | `concepts.augment` |
| P4 | model_1 extract | `pipeline.embed_images` on augmented patches |
| P4 | model_2 train | `concepts.train_extractor` |
| P4 | model_2 evaluate | `concepts.score_patches` |
| P4 | tool_2 compose | `renderScoredView` (web) |
| P4 | human specify | confidence range sliders |
| P4 | tool_2 select | `concepts.candidates` |
| P4 | human evaluate | ✓/✗ per candidate + judgment text |
| P4 | human assign (loop) | "Add to training set & retrain" → back to P4 start |
| P5 | tool_4 select | `analysis.concept_patches` |
| P5 | tool_1 extract | `analysis.concept_images` |
| P5 | tool_4 evaluate | `analysis.tcav_scores`, `analysis.confusion` |
| P5 | tool_2 compose | `renderAnalysisView` (web) |
| P5 | human evaluate | diagnosis text field |
| P6 | human specify | comparison model form |
| P6 | model_3 assign | `pipeline.classify_images(role="model_3")` |
| P6 | tool_4 evaluate ×2 | `analysis.confusion`, `analysis.difference` |
| P6 | tool_2 translate | `renderComparison` (web) |
| P6 | human evaluate | comparison judgment field |

## Open choices and defaults taken

- Classifier under analysis (model_1): Claude (Sonnet) via the CLI, as required; model_3 defaults to Haiku.
- model_2 (train/evaluate): a logistic regression trained locally in NumPy — a learned model, but
  "train" cannot be done by a prompt-only LLM call. Documented in NOTES.md.
- Dataset: a generated synthetic set (4 shape classes with colour/texture concepts); any folder of
  `class/*.png|jpg` can be substituted.
- Layout: single page, tabs per stage (Overview, Patches, Concept, Analysis, Compare).
- No steps are added to the design.
