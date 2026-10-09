# PLAN — System X (attention-guided fine-tuning of a multi-label medical image classifier)

Design: `design.json` (3 processes, validated with `design design.json`; no references, no images).

## Stack (repository was empty)

- **Backend**: Python 3.13 + FastAPI + PyTorch/torchvision (`backend/`). The design's `model` is a
  *convolutional neural network classifier*, so the `[model assign]` steps are CNN inference and the
  Grad-CAM / fine-tuning steps need gradients — this cannot be done by an LLM.
- **Model provider boundary**: every `[model assign]` step goes through one function,
  `backend/model_provider.py::assign()`. Default provider `cnn` (the trained classifier). A `claude`
  provider is implemented with the local Claude Code CLI (`claude -p --output-format json`, CLAUDECODE
  removed from env) behind `call_claude()`, selectable with `MODEL_PROVIDER=claude`, per the experiment
  instruction. Grad-CAM always comes from the CNN.
- **Frontend**: one static page, vanilla ES modules + SVG/canvas, served by FastAPI (no build step).
- **Persistence**: in-memory session + files under `runs/` (uploaded images, classifier weights per round).
- **Sample data**: `scripts/make_sample_data.py` generates synthetic chest-radiograph-like images with
  4 findings and a spurious corner marker correlated with one finding (so attention correction is visible).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| images | list of image files (RGB PNG/JPG) | uploaded medical images | `backend/data.py` `Dataset.images` |
| labels | table image × label (0/1) | multi-label findings | `Dataset.labels` |
| label_statistics | table | per-label frequency + co-occurrence counts | `data.py::extract_label_statistics` |
| cooccurrence_view | SVG matrix heatmap | label co-occurrence | `frontend/views.js::renderCooccurrenceView` |
| model_choice | categorical {simple_cnn, resnet18, mobilenet_v3_small} | architecture | `state.model_choice` |
| training_config | record {epochs, learning_rate, batch_size, image_size, val_fraction, test_fraction, seed, finetune_epochs, attention_loss_weight} | training settings | `backend/schemas.py::TrainingConfig` |
| training/validation/test_images | lists of image ids | data split | `data.py::decompose_split` |
| classifier | torch weights file per version | trained classifier | `runs/classifier_<n>.pt`, `models.py` |
| predictions / updated_predictions | table image × label probability | predicted labels | `model_provider.assign` |
| heatmaps | Grad-CAM arrays → PNG overlays | where the CNN looks | `models.py::grad_cam`, `/api/heatmap` |
| focus_label | categorical (label set) | label to inspect | UI select |
| ranking_criterion | categorical {confidence, uncertainty, false_positive, false_negative} | prioritisation | UI select |
| ranked_cases | table | validation images ordered by criterion | `ranking.py::rank_cases` |
| selected_images | list of image ids | images to annotate | UI checkbox state |
| annotation_masks | polygons (normalised coords) per image+label | where the CNN should attend | canvas editor, `state.annotations` |
| performance_metrics | table per label: AUC, F1, precision, recall, accuracy before/after | test-set metrics | `metrics.py::evaluate` |
| attention_comparisons | before/after heatmap pairs | attention change | `/api/comparisons` |
| technical_review | text | engineer's comments | review panel textarea |
| approved_heatmaps | list of image ids+label | accepted model attention | UI "Approve attention" |
| accepted_masks | polygons from thresholded CAM | guidance from approved attention | `guidance.py::heatmap_to_polygon` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | [tool extract] | `data.extract_label_statistics` (`POST /api/dataset`) |
| 1 | [tool translate] | `renderCooccurrenceView` (frontend SVG) |
| 1 | [human_1 select] model_choice | architecture radio cards |
| 1 | [human_1 specify] training_config | config form |
| 1 | [tool decompose] | `data.decompose_split` (stratified-ish random split) |
| 1 | [tool train] | `models.train_classifier` (background job, `POST /api/train`) |
| 2 | [model assign] | `model_provider.assign` on validation images |
| 2 | [tool translate] heatmaps | `models.grad_cam` for every label |
| 2 | [human_1 select] focus label + criterion | two selects |
| 2 | [tool rank] | `ranking.rank_cases` |
| 2 | [human_1 select] selected_images | checkboxes in ranked table |
| 2 | [human_1 specify] annotation_masks | polygon drawing on canvas |
| 2 | [tool train] | `models.finetune_classifier` (BCE + Grad-CAM attention loss) |
| 2 | [model assign] updated_predictions | `model_provider.assign` on test images |
| 2 | [tool evaluate] | `metrics.evaluate` |
| 2 | [tool translate] comparisons | before/after Grad-CAM pairs |
| 2 | [human_2 evaluate] | engineer review textarea |
| 2 | [human_1 evaluate] → loop | "Accept & refine again" / "Revert" / "Satisfied" |
| 3 | [human_1 select] approved_heatmaps | "Approve model attention" on a heatmap |
| 3 | [tool translate] | `guidance.heatmap_to_polygon` |
| 3 | [tool train] | same fine-tune call, using accepted masks as guidance |

## Open choices and defaults taken

- Layout: three-tab workflow (1 Data & model · 2 Inspect & annotate · 3 Review rounds).
- Two humans: physician and ML engineer share the app; review panel has an engineer section and a physician decision section.
- Default model: `simple_cnn`, 128 px, CPU (override with `DEVICE=mps`).
- Upload format: images + `labels.csv` (`image,<label1>,<label2>,…` with 0/1, or `image,labels` with `|`-separated names).
- Process 3 and process 2 share one fine-tune button; both kinds of guidance are used together, and evaluation (P2 tail) runs after every fine-tune.
