# PLAN — implementing "System X" from design.json

Stack (empty repo → minimal): one Node 20 package. Backend: Express + TypeScript (run with `tsx`), `sharp` for all image work.
Frontend: Vite + React + TypeScript, plain CSS, hand-written SVG charts. No database: JSON files under `data/`.
Model provider: every model step goes through `callModel()` in `server/model.ts`, which shells out to
`claude -p … --output-format json` (CLAUDECODE removed from env). Swapping providers = rewriting that one function.

## Actor mapping

| Actor | Realisation |
| --- | --- |
| model_1 (task model) | Claude (default `sonnet`) as an image classifier (`assign`) and as a feature extractor (`extract`: rates each patch on a fixed list of visual attributes from the chosen "layer" → numeric vector) |
| model_2 (concept classifier) | a linear+sigmoid classifier over embeddings. `train` = Claude fits weights/bias from labeled vectors (numbers only, no concept name — the name is not in that state). `evaluate` = forward pass of those weights over all patch embeddings |
| model_3 (comparison model) | Claude with a different model id (`haiku`/`opus`/`sonnet`) chosen by the user, same classification prompt |
| tool_1 | `server/tools/images.ts`: dataset loading, grid patch segmentation, retrieval of original images |
| tool_2 | t-SNE + non-overlapping grid layout (`server/tools/layout.ts`), filtering endpoints, React views |
| tool_3 | `server/tools/augment.ts`: flips, rotations, scale-crops, hue/brightness shifts via sharp |
| tool_4 | `server/tools/metrics.ts`: metrics, confusion matrices, concept top-k selection, TCAV, differences |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| images | `ImageItem[]` | dataset images (PNG) | server/tools/images.ts |
| ground_truth_labels | `gt` field on ImageItem | class from folder name | server/tools/images.ts |
| predicted_labels | `pred` field on ImageItem | model_1 class | server/pipeline.ts |
| patches | `Patch[]` | 3×3 grid crops of every image | server/tools/images.ts |
| embeddings | `number[]` per patch | attribute ratings 0–1 | server/pipeline.ts |
| layout | `{x,y}` grid cell per patch | t-SNE → grid | server/tools/layout.ts |
| patch_view | React `PatchView` | thumbnails on grid + overlays | client/src/components/PatchView.tsx |
| model_metrics | `ModelMetrics` table | per-class support/correct/precision/recall | server/tools/metrics.ts |
| model_summary | React `ModelSummary` | bar chart + confusion matrix | client/src/components/ModelSummary.tsx |
| patch_filter | `PatchFilter` record | gt class, pred class, correctness | client/src/types.ts |
| filtered_patches | derived list | patches passing filter | client/src/App.tsx |
| selected_examples | `Set<patchId>` | user's picks | client/src/App.tsx |
| concept_name | string | user text | client ConceptPanel |
| labeled_patches / concept_labels | `LabeledPatch[]` {patchId, crop?, label: pos/neg} | server/concepts.ts |
| augmented_patches | PNG files + labels | server/tools/augment.ts |
| augmented_embeddings | `number[][]` | model_1 extract | server/concepts.ts |
| concept_extractor | `{weights,bias,dims,layer}` | model_2 | server/concepts.ts |
| concept_scores | `number[]` per patch | sigmoid outputs | server/concepts.ts |
| scored_view | PatchView with score overlay | client |
| confidence_filter | `{min,max}` | slider | client ConceptPanel |
| candidate_patches | patch ids in range | client |
| concept_judgment | text per round | client → server round history |
| concept_patches | top-k ids | server/tools/metrics.ts |
| concept_images | image ids | server/diagnose.ts |
| tcav_scores | number per class | server/tools/metrics.ts |
| confusion_matrix | number[][] | server/tools/metrics.ts |
| analysis_view | React `AnalysisView` | client |
| diagnosis | text | client → server |
| comparison_model | `{model}` record | client CompareView |
| comparison_predictions | labels per concept image | server/diagnose.ts |
| other_confusion_matrix / difference_matrix | number[][] | server/tools/metrics.ts |
| comparison_view / comparison_judgment | React `CompareView` + text | client |

## Transformations (process order)

1. Preprocess: `[model_1 assign]` classifyImages · `[tool_1 decompose]` decomposePatches · `[model_1 extract]` extractEmbeddings · `[tool_2 translate]` tsneGridLayout · `[tool_2 compose]` PatchView
2. Summary: `[tool_4 evaluate]` computeModelMetrics · `[tool_2 translate]` ModelSummary
3. Concept: `[human specify]` filter bar · `[tool_2 select]` applyPatchFilter · `[human select]` click/drag on grid · `[human specify]` concept name field · `[human assign]` "+ positive / − negative" (with optional crop)
4. Train: `[tool_3 expand]` augmentPatches · `[model_1 extract]` extractEmbeddings · `[model_2 train]` trainConceptExtractor · `[model_2 evaluate]` scoreConcept · `[tool_2 compose]` score overlay · `[human specify]` confidence range slider · `[tool_2 select]` candidates · `[human evaluate]` judgment text · `[human assign]` label candidates → loop ("Retrain", rounds kept)
5. Diagnose: `[tool_4 select]` selectConceptPatches · `[tool_1 extract]` conceptImages · `[tool_4 evaluate]` tcav + confusion · `[tool_2 compose]` AnalysisView · `[human evaluate]` diagnosis text
6. Compare: `[human specify]` model menu · `[model_3 assign]` classifyImages(model) · `[tool_4 evaluate]` confusion · `[tool_4 evaluate]` difference · `[tool_2 translate]` CompareView · `[human evaluate]` judgment text

## Open choices (defaults taken)

- Dataset: no dataset supplied → generate a synthetic 3-class shape dataset (circle/square/triangle) with textured backgrounds and hard cases; any `data/images/<class>/*.png` folder can replace it.
- Classification only (no segmentation).
- Patches: regular 3×3 grid (no super-pixels).
- Layout: three columns — model summary left, patch grid centre, concept/analysis/compare tabs right.
- Persistence: JSON on disk, model-call cache keyed by prompt+image hash.
- No images or references in the design.
