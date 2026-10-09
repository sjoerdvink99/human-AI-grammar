# PLAN — System X

The design (`design.json`) has no goal, descriptions, representation descriptions, references or images.
Everything below is inferred from the structure of the six processes. Per the experiment instructions
the plan is not confirmed with the user; the recommended defaults are taken.

## Interpretation

A **large image** (r1) is cut into tiles, three distinct model roles analyse and score the tiles, the
scores are tabulated, and deterministic code proposes **candidate regions at three zoom levels**
(coarse r7, medium r8, fine r9), ranks them (r10) and describes them in text (r11). The human then
**navigates hierarchically** (coarse → medium → fine), judges a fine region, makes annotated snapshots,
re-filters the candidates with their own criteria, and jumps between sibling medium regions.

Working title: **"Tile Triage — AI-guided multi-scale image review"**.

## Stack

| Concern | Choice |
| --- | --- |
| Frontend | React 18 + TypeScript, Vite |
| Backend | Node 20 + Express (TypeScript, run with `tsx`) |
| Image processing (tools) | `sharp` (server-side tiling/cropping), canvas in browser for overlays & snapshot |
| Model provider | `callModel()` in `server/model.ts` → `claude -p --output-format json` with `CLAUDECODE` unset; `MODEL_PROVIDER=mock` swaps in a deterministic mock |
| Validation | `zod` schemas for every model output, one retry on invalid output |
| Persistence | In-memory sessions + files under `data/<sessionId>/` (tiles, original) |
| Tests | `vitest` for the deterministic tool steps |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 `image` | artifact visual | uploaded image (PNG/JPEG), with width/height | `shared/types.ts` `SourceImage` |
| r2 `tiles` | artifact visual * | grid tiles (default 4×4), each with row/col/bbox and PNG URL | `Tile` |
| r3 `features` | artifact numeric * | per tile, 5 named features in [0,1] (content_density, structural_detail, color_variation, irregularity, clarity) | `TileFeatures` |
| r4 `tileScores` | evaluation numeric * | per tile, model_2 interest score in [0,1] + short reason | `TileScore` |
| r5 `priorities` | evaluation numeric * | per tile, model_3 calibrated priority in [0,1] considering neighbours | `TilePriority` |
| r6 `table` | artifact tabular | one row per tile: position, features, interest, priority | `TileTable` |
| r7 / r8 / r9 `coarse/medium/fine regions` | selection spatial * | candidate windows of 3×3 / 2×2 / 1×1 tiles, kept by criteria | `Region` |
| r10 `ranks` | artifact numeric * | rank (1 = most important) + score per region, within each level | `RegionRank` |
| r11 `descriptions` | artifact language * | templated text per region (location, score, dominant features) | `RegionDescription` |
| r12 / r14 / r16 / r22 | selection spatial | the region the human picked (coarse / medium / fine / sibling medium) | `NavState` |
| r13 / r15 / r17 | artifact visual | zoomed crops of the picked coarse / medium / fine region | rendered crop URLs |
| r18 `judgement` | evaluation categorical | agree / disagree / unsure on the fine region | `Judgement` |
| r19 `snapshotLayer` | selection categorical | overlay for the snapshot: heatmap / outline / both | `SnapshotLayer` |
| r20 `snapshot` | artifact multimodal | annotated image (PNG) + caption with scores | `Snapshot` |
| r21 `criteria` | instruction record | { minScore, topKPerLevel, minFeature: {feature, value} \| null } | `Criteria` |

## Transformations (process order)

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 Analyse | [tool decompose] | `decomposeImage()` (sharp grid tiling) | `server/tools/image.ts` |
| | [model_1 extract]~ | `extractFeatures()` — vision prompt over tile files | `server/models.ts` |
| | [model_2 evaluate]~ | `evaluateTiles()` — vision prompt, tiles + features | `server/models.ts` |
| | [model_3 evaluate]~ | `prioritizeTiles()` — text prompt, grid of features + scores | `server/models.ts` |
| | [tool compose] | `composeTable()` | `shared/tools.ts` |
| | [tool select] | `selectRegions()` (default criteria) | `shared/tools.ts` |
| | [tool rank] | `rankRegions()` | `shared/tools.ts` |
| | [tool translate] | `describeRegions()` | `shared/tools.ts` |
| 2 Navigate | [human select] coarse | click coarse region on overview / list | `src/components/Navigator.tsx` |
| | [tool translate] | `/api/crop` → zoomed crop r13 | `server/tools/image.ts` |
| | [human select] medium | click medium region inside r13 | `Navigator.tsx` |
| | [tool translate] | crop r15 | `server/tools/image.ts` |
| 3 Review | [human select] fine | click fine region inside r15 | `Navigator.tsx` |
| | [tool translate] | crop r17 (full resolution) | `server/tools/image.ts` |
| | [human evaluate] | Agree / Disagree / Unsure buttons | `src/components/ReviewPanel.tsx` |
| 4 Snapshot | [human select] | layer toggle (heatmap/outline/both) | `src/components/SnapshotPanel.tsx` |
| | [tool compose] | `composeSnapshot()` canvas render + caption | `src/lib/snapshot.ts` |
| 5 Re-filter | [human specify] | criteria form | `src/components/CriteriaPanel.tsx` |
| | [tool select] | `selectRegions(criteria)` | `shared/tools.ts` |
| | [tool rank] | `rankRegions()` | `shared/tools.ts` |
| 6 Jump | [human select] | sibling medium region list with ranks / overlay click | `Navigator.tsx` |
| | [tool translate] | crop r15_2 | `server/tools/image.ts` |

## Images

The design lists no images.

## Open choices (defaults taken)

- Domain: generic (any large image: maps, scans, micrographs, photos). 
- Grid: 4×4 tiles by default (6×6 selectable) to keep model calls tractable.
- Layout: three columns — left: overview + candidate lists; centre: zoom navigator (breadcrumb coarse → medium → fine); right: tabs for table, criteria, review, snapshots.
- Persistence: in-memory + disk tiles; no database.
- Progress: process 1 runs as a background job, client polls step status.
