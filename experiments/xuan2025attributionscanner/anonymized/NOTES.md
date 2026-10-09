# NOTES — decisions the design did not determine

The design gives only five expressions over opaque identifiers (`r1` … `r23`). It has no goal, no
system or process descriptions, no representation descriptions, no references and no images. So
nearly everything about *meaning* was inferred from the roles, media, operations and data flow.

## Interpretation of the design

| Identifier | Design type | What I decided it is |
| --- | --- | --- |
| r1 | artifact visual* | dataset images |
| r2 | label categorical* | ground‑truth class labels |
| r3 | artifact numeric (r3_1 → r3_2) | the classifier's parameters: one reliance weight per concept |
| r4 | artifact numeric* | per‑image features: weighted concept activations + 4×4 location grids |
| r5 | label categorical* | predicted class |
| r6 | evaluation numeric* | prediction confidence |
| r7 | artifact spatial* | per‑image 4×4 saliency map |
| r8 | artifact numeric* | composed embedding (concept vector + down‑weighted spatial summary, L2‑normalised) |
| r9 | artifact spatial* | 2‑D UMAP projection |
| r10 | label categorical* | k‑means cluster ids |
| r11 | evaluation tabular | per‑cluster stats: n, accuracy, error rate, mean confidence, class mix, prediction mix, top concepts |
| r12 | artifact spatial* | convex hull + centroid per cluster in the projection |
| r13 | artifact visual* | SVG path per hull, padded, coloured by error rate |
| r14 | artifact visual | the overview map (points + regions) |
| r15 | artifact tabular | the cluster table |
| r16 | selection categorical | selected cluster id |
| r17 / r18 / r19 | visual* / spatial* / visual* | cluster images / their saliency grids / heatmap overlays |
| r20 | label record* | annotation: {cluster, name, verdict, concepts, note} |
| r21 | evaluation numeric* | annotation scores: accuracy gap, concept feature share, saliency share |
| r22 | selection categorical* | images chosen for fixing |
| r23 | artifact visual* | images with spurious evidence masked grey |

- Overall reading: an error‑analysis tool for image classifiers — find clusters of systematic
  failure, inspect saliency, label failures (especially spurious correlations), then fix the model
  by augmenting and retraining.
- Process triggers (none given): P1+P2 run together on "Run analysis"; P3 on clicking a cluster;
  P4 on submitting the annotation form; P4's loop (`human modify`) is the Edit/Delete buttons and
  never ends on its own; P5 on "Fix & retrain", which then automatically re‑runs P1+P2 with r3_2.
- `[tool_5 compose]` producing r14 + r15 is realised by the server assembling the overview payload and
  the React components drawing it, not a server‑rendered image.
- `tool_5` appears in P2 and P3 and `tool_4`/`tool_1` twice; I kept the numbering in function names
  (`tool5…`, `tool4…`) but did not force them into one module/class.
- Annotations are stored per analysed model version; re‑running the analysis of a version clears
  them, because cluster ids change.
- P4's loop returns to a state without r21; I recompute r21 on every annotation change and show it
  next to each annotation.

## The model (forced by the experiment: Claude Code CLI)

- A single function, `callModel()` in `server/model/provider.ts`, spawns
  `claude -p <prompt> --output-format json` with `CLAUDECODE` deleted from the env; it parses the
  `result` field, extracts the first JSON object, validates it, and retries once.
  `setProvider()` swaps the provider (the tests use a stub).
- Because the design's "model" is a classifier whose numeric parameters get *trained* (r3_1 → r3_2),
  and an LLM's weights cannot be trained, I built a **concept‑bottleneck classifier**:
  - **[model extract]**: Claude vision reads images (batches of 6, 4 in parallel, Read tool only)
    and rates a fixed concept vocabulary with a 0–1 activation and a 4×4 grid. Raw outputs are
    cached per file; r3 weights are multiplied in afterwards.
  - **[model assign]**: Claude text classifies from the weighted concept features only, learning the
    mapping in‑context from the labelled "train" split (batches of 12). The prompt tells it not to use
    outside knowledge of concept names so it behaves like a learned head (and can pick up spurious
    correlations, which is the point of the tool).
  - **[tool_7 train]**: deterministic re‑fit of the weights. The frozen backbone is run on the masked
    images (r23); each concept's relevance is its largest one‑vs‑rest class‑mean difference on that
    augmented data with the true labels (r2), normalised by the maximum; then
    w_new = w · (1 − lr + lr · relevance), lr = 0.9. Not gradient descent, but a simple, explainable
    stand‑in. The backbone calls inside a tool step are a deviation from the design's tool/model split.
    (A first version that used the activation drop between original and masked images was too weak,
    because 4×4 masking leaves background visible around the object.)
  - **Pruning**: concepts with weight < 0.35 (`PRUNE_BELOW`) contribute 0 to r4. Without it the
    in‑context head still exploited a down‑weighted but perfectly correlated background feature.
- Prompts are in `server/model/prompts.ts`. Outputs are validated: every requested file/id must be
  present, labels must be one of the classes, numbers are clamped to [0,1], grids padded to 16.

## Tool algorithms

- Saliency (tool_1 extract): CAM‑like — Σ_k relevance_k(predicted class) · feature_k · grid_k, with
  relevance = how much the concept's mean among images predicted as that class exceeds its overall
  mean (+0.05 floor), normalised to max 1.
- Projection: `umap-js`, nNeighbors = min(10, n−1), minDist 0.2, seeded.
- Clustering: own k‑means++ (seeded), k = 6 by default (`CLUSTERS` env).
- Regions: convex hull (monotone chain), padded 3.5% outward; degenerate clusters drawn as squares.
- Colour: linear slate‑to‑red ramp by error rate.
- Masking keeps any cell where a non‑flagged, non‑diffuse concept is ≥ 0.5 and never blanks a whole image.
- Annotation scores (tool_6): accuracy gap vs. overall; share of the cluster's feature mass on the
  annotated concepts; share of saliency mass in cells where those concepts are present.
- Selection (tool_7 select): all audited images in clusters annotated *spurious* whose scores show
  any reliance on the named concepts. A spurious annotation must name ≥1 concept (enforced server‑side).
- Augmentation (tool_7 modify): grey (#808080) out grid cells where a flagged concept is ≥ 0.5 and
  saliency ≥ 0.2. Done with `sharp`.

## Data

- No dataset was given. I generate a synthetic one (`scripts/make-dataset.ts`): 66 PNGs of
  circles / squares / triangles on blue / green / orange striped or dotted backgrounds. Reference
  ("train") split (30): background always matches the class, and 60% contain a second, distractor
  shape so shape evidence looks ambiguous. Audit ("test") split (36): background matches in 35%,
  40% faint shapes, no distractors. (A first version without distractors gave 100% accuracy: Claude's
  head simply used shape, so there was nothing to audit.)
- Observed with the real CLI: v1 audit accuracy 47%, clusters organised by background; after
  annotating the background clusters as spurious and Fix & retrain, v2 reaches 100%.
- Concept vocabulary (10): three shapes, three backgrounds, two textures, "small or faint object",
  "object near image border".
- Datasets are folders with `labels.csv` (+ `concepts.json`); only the `test` split is audited.
- Persistence: JSON files in `data/` (models, cache, runs, annotations, augmented images). No database.

## Stack, layout, styling, interaction

- Node 20, Express + TypeScript via `tsx`; Vite + React 19 + TypeScript, Express 5; no state library, no UI kit,
  hand‑written CSS. Libraries: `sharp`, `umap-js`, `concurrently` (dev).
- Long model work runs as server jobs polled every 1.2 s; the UI shows the current step, a
  spinner and an expandable log.
- Layout: sticky top bar (dataset, model version, Run analysis, accuracy KPI); two columns —
  left: overview map, cluster table (sorted by error rate, accuracy bars, annotation chips),
  model‑versions panel (accuracy + per‑concept weight bars + Fix & retrain + masked images);
  right: selected cluster gallery (toggle image / saliency / both; misclassified first, red border)
  and the annotation panel (verdict segmented buttons, concept chips, note, scores, Edit/Delete).
- Map: misclassified points as red crosses, correct as dark dots, hover tooltip with thumbnail.
- Verdict set: spurious cue, genuine error, behaves correctly, unclear.

## Did the design remind me of a published system?

Yes. The pipeline — classifier features → saliency/CAM → embedding projection and clustering →
per‑cluster error overview → human inspection of cluster images with class‑activation overlays →
human annotation of spurious associations → masking the spurious regions and retraining — strongly
resembles **ESCAPE** (Ahn et al., "ESCAPE: Countering Systematic Errors from Machine's Blind Spots
via Interactive Visual Analysis", CHI 2023). It also echoes slice‑discovery tools (e.g. Domino,
Spotlight) and saliency‑agreement work (Shared Interest).

Choices that came from that recollection rather than from the design:
- Reading the whole design as "find and fix spurious correlations in an image classifier", and r7
  as a CAM‑style saliency map, r20 verdicts including "spurious".
- Making the retraining step suppress the annotated concept by masking its evidence (r23) — ESCAPE
  regularises the model away from the spurious concept; my weight update is a simplified analogue.
- The synthetic dataset with a planted background/class correlation (the classic spurious‑cue setup).
- Using annotation scores (r21) that quantify how much the model relies on the annotated concept.

Choices made independently of that knowledge: the concept‑bottleneck construction around Claude,
the 4×4 grids, UMAP + k‑means, the hull map, the layout and styling.
I did not consult the original paper or any external source during the build.
