# PLAN — System X

The design (`design.json`) has five processes, no goal, no descriptions, no representation
descriptions, no references and no images. Everything below that is not literally an expression
is an inferred reading, taken as the default (per the experiment instructions, no confirmation was awaited).

## Inferred reading of the design

An image classifier is audited for systematic errors (e.g. spurious correlations):

1. **Process 1 — analyse**: the classifier (`r3`) runs over a labelled image set (`r1`, `r2`),
   producing internal features (`r4`), predictions (`r5`) and confidences (`r6`). Tools derive
   per‑image saliency maps (`r7`), a composed feature vector (`r8`), a 2‑D projection (`r9`) and
   clusters (`r10`).
2. **Process 2 — overview**: per‑cluster performance table (`r11`), cluster regions in the
   projection (`r12`), rendered region shapes (`r13`), composed into an overview map (`r14`) and a
   cluster table (`r15`).
3. **Process 3 — inspect**: the human selects a cluster (`r16`); the tool pulls its images (`r17`)
   and saliency maps (`r18`) and renders saliency overlays (`r19`).
4. **Process 4 — annotate**: the human labels the cluster (`r20`: name, verdict, responsible
   concepts, note); a tool scores the annotation (`r21`); the human edits annotations (loop).
5. **Process 5 — fix**: a tool selects the images affected by clusters annotated as spurious
   (`r22`), augments them by masking the spurious evidence (`r23`), and trains the model into a new
   version (`r3_2`).

### The model (Claude CLI, as required)

The classifier is a *concept‑bottleneck classifier*:
- **[model extract]** — Claude (vision, via `claude -p`) reads each image and reports, for a fixed
  concept vocabulary, an activation in [0,1] plus a 4×4 location grid. These are multiplied by the
  model parameters `r3` (one reliance weight per concept) → features `r4`.
- **[model assign]** — Claude (text only) classifies each image from its weighted concept features
  → predicted label `r5` and confidence `r6`. Because it only sees features, down‑weighting a concept
  in `r3` really changes behaviour.
- `r3` is therefore a numeric vector of per‑concept weights (initially all 1). `[tool_7 train]`
  updates it deterministically (see below), giving `r3_2`.

All model calls go through `server/model/provider.ts → callModel()`, which shells out to
`claude -p --output-format json` with `CLAUDECODE` removed from the environment.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 images | artifact visual* | PNG images of the dataset | `data/datasets/<name>/images`, `server/types.ts: Image` |
| r2 groundTruth | label categorical* | true class per image | `labels.csv`, `Image.label` |
| r3 modelWeights | artifact numeric (versioned r3_1, r3_2…) | per‑concept reliance weights | `data/models/<dataset>/vN.json`, `ModelVersion` |
| r4 features | artifact numeric* | weighted concept activations + 4×4 grids per concept | `Analysis.features` |
| r5 predictions | label categorical* | predicted class | `Analysis.predictions` |
| r6 confidences | evaluation numeric* | confidence 0–1 | `Analysis.confidences` |
| r7 saliency | artifact spatial* | 4×4 saliency grid per image | `Analysis.saliency` |
| r8 embeddings | artifact numeric* | composed normalised feature vector | `Analysis.embeddings` |
| r9 projection | artifact spatial* | 2‑D UMAP position per image | `Analysis.projection` |
| r10 clusters | label categorical* | cluster id per image | `Analysis.clusters` |
| r11 clusterStats | evaluation tabular | per‑cluster n, accuracy, error rate, mean confidence, class mix | `Overview.clusterStats` |
| r12 clusterRegions | artifact spatial* | convex hull + centroid per cluster | `Overview.regions` |
| r13 regionShapes | artifact visual* | SVG path per region, coloured by error rate | `Overview.shapes` |
| r14 overviewMap | artifact visual | SVG map: points + hulls | `web/src/components/OverviewMap.tsx` |
| r15 clusterTable | artifact tabular | sorted cluster table | `web/src/components/ClusterTable.tsx` |
| r16 selectedCluster | selection categorical | chosen cluster id | `App` state |
| r17 clusterImages | artifact visual* | images of the cluster | `ClusterDetail` |
| r18 clusterSaliency | artifact spatial* | their saliency grids | `ClusterDetail` |
| r19 saliencyOverlays | artifact visual* | heatmap overlays | `SaliencyOverlay.tsx` (canvas) |
| r20 annotations | label record* | {cluster, name, verdict, concepts, note} | `data/annotations/<dataset>.json` |
| r21 annotationScores | evaluation numeric* | accuracy gap, concept reliance, saliency share | `tool6EvaluateAnnotations` |
| r22 fixSelection | selection categorical* | image ids chosen for fixing | `tool7Select` |
| r23 augmentedImages | artifact visual* | images with spurious regions masked | `data/augmented/...` |

## Transformations

| # | actor op | function | file |
| --- | --- | --- | --- |
| P1 | model extract | `modelExtract` | `server/pipeline/process1.ts` |
| P1 | model assign | `modelAssign` | `server/pipeline/process1.ts` |
| P1 | tool_1 extract | `tool1ExtractSaliency` | `server/pipeline/process1.ts` |
| P1 | tool_1 compose | `tool1ComposeEmbeddings` | `server/pipeline/process1.ts` |
| P1 | tool_2 translate | `tool2Project` (UMAP) | `server/pipeline/process1.ts` |
| P1 | tool_3 assign | `tool3Cluster` (k‑means) | `server/pipeline/process1.ts` |
| P2 | tool_5 evaluate | `tool5EvaluateClusters` | `server/pipeline/process2.ts` |
| P2 | tool_4 extract | `tool4ExtractRegions` | `server/pipeline/process2.ts` |
| P2 | tool_4 translate | `tool4RenderShapes` | `server/pipeline/process2.ts` |
| P2 | tool_5 compose | `OverviewMap` + `ClusterTable` | `web/src/components/` |
| P3 | human select | click hull / point / table row | `OverviewMap`, `ClusterTable` |
| P3 | tool_5 select | `tool5SelectCluster` | `server/pipeline/process3.ts` |
| P3 | tool_5 translate | `SaliencyOverlay` (heatmap render) | `web/src/components/SaliencyOverlay.tsx` |
| P4 | human assign | annotation form | `web/src/components/AnnotationPanel.tsx` |
| P4 | tool_6 evaluate | `tool6EvaluateAnnotations` | `server/pipeline/process4.ts` |
| P4 | human modify (loop) | edit/delete annotation | `AnnotationPanel` |
| P5 | tool_7 select | `tool7Select` | `server/pipeline/process5.ts` |
| P5 | tool_7 modify | `tool7Augment` (mask cells, sharp) | `server/pipeline/process5.ts` |
| P5 | tool_7 train | `tool7Train` | `server/pipeline/process5.ts` |

## Open choices and defaults taken

- Stack: Node 20, Express + TypeScript (tsx) backend, Vite + React + TypeScript frontend.
- Model provider: Claude Code CLI behind `callModel()`.
- Persistence: JSON files under `data/`.
- Dataset: a bundled synthetic dataset (shapes on backgrounds with a planted background/class
  correlation), generated by `npm run make-data`; custom datasets via a folder with `labels.csv` + `concepts.json`.
- Libraries: `umap-js` (projection), `sharp` (image rendering/masking), own k‑means and convex hull.
- Layout: single page — left: overview map + cluster table; right: cluster detail with saliency
  gallery + annotation panel; top bar: dataset / model version / run / fix & retrain.
