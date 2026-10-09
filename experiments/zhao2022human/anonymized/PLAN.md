# PLAN — System X

The design (`design.json`) has six processes with opaque identifiers (r1…r35), and no goal,
descriptions, representation descriptions, references or images. This plan therefore infers
the meaning of every identifier from its role and medium and from how it flows between steps.
Per the experiment instructions, I took my own recommended defaults and did not wait for confirmation.

## Interpretation

A visual analytics tool for **auditing an image classifier with human-defined visual concepts**:

1. The classifier (model_1) labels a dataset of images. The images are cut into patches, and the
   classifier extracts a feature vector for each patch. The vectors are projected to 2-D and shown
   as a map of patch thumbnails.
2. A confusion matrix compares predicted and true labels.
3. The user brushes a region of the map, picks patches, names a concept, and labels the patches
   as positive or negative examples.
4. The examples are augmented, embedded, and used to train a concept model (model_2). The concept
   model scores every patch. The user looks at the top-scoring patches, writes feedback, and adds
   more labels (loop).
5. Images that contain the concept are pulled out, and the classifier's accuracy with and without
   the concept is tabulated and charted.
6. The user configures a second classifier (model_3), which relabels those images. The two
   classifiers are compared.

## Stack (empty repo → minimal stack)

- Backend: Python 3.13 + FastAPI + Pillow + numpy + scikit-learn (t-SNE), in `.venv`.
- Frontend: one static page (vanilla JS + hand-written SVG, no build step), served by FastAPI.
- Model provider: the local `claude -p --output-format json` CLI, run with `CLAUDECODE` removed,
  behind `call_model()` in `backend/provider.py`. The CLI may use only the `Read` tool, so it can open image files.
- Persistence: JSON state on disk (`data/run/state.json`), patch PNGs under `data/run/`, and a
  model-call cache in `data/cache/`.
- Dataset: a generated synthetic shapes dataset (circle / square / triangle with colours,
  textures, backgrounds, occluders, low contrast), plus an upload endpoint for your own images.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 images | artifact visual * | dataset images (PNG) | backend/dataset.py, state.images |
| r2 true_labels | label categorical * | ground-truth class per image | state.images[].true_label |
| r3 predicted_labels | label categorical * | model_1 predicted class per image (restricted to the class set) | state.images[].pred_label |
| r4 patches | artifact visual * | grid crops of each image | backend/tools.py decompose, state.patches |
| r5 patch_features | artifact numeric * | 14-dim attribute vector per patch (0–1) | state.patches[].features |
| r6 projection | artifact spatial | 2-D t-SNE coordinates per patch | state.patches[].xy |
| r7 patch_map | artifact visual | scatter of patch thumbnails (SVG) | frontend/app.js renderMap |
| r8 confusion | evaluation tabular | confusion matrix | tools.confusion_matrix |
| r9 confusion_view | artifact visual | heat-map | app.js renderConfusion |
| r10 brush | instruction record | {x0,y0,x1,y1} rectangle on the map | app.js brush |
| r11 brushed_patches | selection visual * | patches inside the rectangle | tools.select_in_region |
| r12 picked_patches | selection visual * | patches the user clicks in the gallery | app.js |
| r13 concept_name | instruction language | concept name / description | state.concepts[name] |
| r14 concept_examples | artifact visual * | example patches of the concept | state.concepts[].examples |
| r15 example_labels | label categorical * | positive / negative per example | state.concepts[].examples[].label |
| r16 augmented | artifact visual * | flipped/rotated/jittered examples | tools.expand |
| r17 augmented_features | artifact numeric * | model_1 features of r16 | model_steps.extract_features |
| r18 concept_vector | artifact numeric | weights over the 14 attributes + bias (versioned by round) | model_steps.train_concept |
| r19 concept_scores | evaluation numeric * | concept score per patch | model_steps.evaluate_concept |
| r20 concept_view | artifact visual | map coloured by score + ranked gallery | app.js |
| r21 score_filter | instruction record | {min,max} score range | app.js |
| r22 filtered_patches | selection visual * | patches in that range | tools.select_by_score |
| r23 concept_feedback | evaluation language | user's verdict on the concept, per round | state.concepts[].rounds[].feedback |
| r24 concept_patches | selection visual * | patches whose score ≥ threshold | tools.select_concept_patches |
| r25 concept_images | artifact visual * | parent images of r24 | tools.extract_images |
| r26 image_concept_scores | evaluation numeric * | max patch score per image | tools.evaluate_concept_impact |
| r27 impact_table | evaluation tabular | accuracy with/without the concept, per class | tools.evaluate_concept_impact |
| r28 impact_chart | artifact visual | grouped bar chart | app.js |
| r29 impact_notes | evaluation language | user's insights | state.concepts[].impact_notes |
| r30 model3_config | instruction record | {model, guidance} for the second classifier | app.js form |
| r31 model3_labels | label categorical * | model_3 predictions on r25 | model_steps.assign_labels_model3 |
| r32 comparison_table | evaluation tabular | per image: true, model_1, model_3 | tools.compare_models |
| r33 comparison_summary | evaluation tabular | accuracy by class for both models | tools.summarize_comparison |
| r34 comparison_chart | artifact visual | bar chart | app.js |
| r35 comparison_notes | evaluation language | user's conclusions | state.concepts[].comparison_notes |

## Transformations

| process | step | implementation |
|---|---|---|
| P1 | model_1 assign | model_steps.assign_labels (Claude reads images, picks a class) |
| P1 | tool_1 decompose | tools.decompose (grid crops) |
| P1 | model_1 extract | model_steps.extract_features (Claude rates attributes per patch) |
| P1 | tool_2 translate | tools.project (t-SNE) |
| P1 | tool_2 compose | /api/state map payload + app.js renderMap |
| P2 | tool_4 evaluate | tools.confusion_matrix |
| P2 | tool_2 translate | app.js renderConfusion |
| P3 | human specify | brush drag on the map |
| P3 | tool_2 select | tools.select_in_region (/api/select_region) |
| P3 | human select | click patches in the gallery |
| P3 | human specify | concept name field |
| P3 | human assign | "Add as positive / negative" buttons |
| P4 | tool_3 expand | tools.expand (augmentations) |
| P4 | model_1 extract | model_steps.extract_features |
| P4 | model_2 train | model_steps.train_concept (Claude fits weights) |
| P4 | model_2 evaluate | model_steps.evaluate_concept (Claude scores patch vectors) |
| P4 | tool_2 compose | app.js renderMap(score mode) + ranked gallery |
| P4 | human specify | score range slider |
| P4 | tool_2 select | tools.select_by_score |
| P4 | human evaluate | feedback textarea |
| P4 | human assign | label filtered patches ± → back to P4 start ("Retrain") |
| P5 | tool_4 select | tools.select_concept_patches |
| P5 | tool_1 extract | tools.extract_images |
| P5 | tool_4 evaluate | tools.evaluate_concept_impact |
| P5 | tool_2 compose | app.js renderImpactChart |
| P5 | human evaluate | impact notes textarea |
| P6 | human specify | model_3 config form |
| P6 | model_3 assign | model_steps.assign_labels_model3 |
| P6 | tool_4 evaluate | tools.compare_models |
| P6 | tool_4 evaluate | tools.summarize_comparison |
| P6 | tool_2 translate | app.js renderComparisonChart |
| P6 | human evaluate | comparison notes textarea |

## Triggers

- P1 runs from the "Run classifier" button. P2 is computed as soon as P1 has predictions.
- P3 and P4 are driven by the user. P4 starts from "Train concept".
- P5 starts from "Analyze impact" once a concept is trained. P6 starts from "Run second model".

## Images

The design has no images.

## Open choices (defaults taken)

- Provider: Claude CLI, `haiku` by default (env `HAI_MODEL`). model_3 defaults to `sonnet`.
- Layout: three columns (sidebar | map | concept panel), with analysis tabs underneath.
- Persistence: JSON file on disk, with a model-call cache.
