# PLAN — System X (mitosis examination with hierarchical AI recommendations)

Design: `design.json` (6 processes, no references, no images).

## Stack (empty repo → minimal stack, recommended default taken)
- One npm package. Backend: Node 20 + Express + `sharp` (tiling, cropping, saliency), run with `tsx`.
- Frontend: Vite + React + TypeScript. Custom slide viewer (CSS-transform viewport + SVG overlays), no viewer library.
- `shared/` TypeScript module for the deterministic recommendation logic (tool select / rank / translate), used by server (process 1) and client (process 5 recompute).
- Model provider: `server/model.ts › callModel()` — the only place that talks to a model. It spawns `claude -p --output-format json --json-schema … --tools Read` with `CLAUDECODE` removed from env; tile image paths are given in the prompt and read with the Read tool. Swapping provider = rewriting that function.
- Persistence: per-scan JSON on disk in `data/scans/<id>/` (scan.png, tiles/, analysis.json, judgments.json).
- Input scans: upload any PNG/JPEG, or generate a synthetic H&E-like scan (procedural, seeded) since no real slide is available offline.

## Representations
| id | type | contents | file |
|---|---|---|---|
| scan | `Scan {id,width,height,url}` | whole-slide image | shared/types.ts, server/scan.ts |
| tiles | `Tile[] {id,col,row,x,y,w,h,path}` | 512 px tiles | shared/types.ts, server/pipeline.ts |
| cell_counts | `number` per tile (`TileAnalysis.cellCount`) | model_1 output | shared/types.ts |
| proliferation_scores | `number∈[0,1]` per tile | model_2 output | shared/types.ts |
| mitosis_scores | `MitosisDetection[] {id,tileId,x,y,probability}` | model_3 output, scan coordinates | shared/types.ts |
| criteria | `CriteriaRow[]` table per tile (count, prolif, mitosis count, normalized, combined) | shown as sortable table | shared/recommend.ts, src/components/CriteriaTable.tsx |
| local_recommendations | `Region[]` 2×2-tile windows (low magnification) | shared/recommend.ts |
| hpf_recommendations | `Region[]` tile-sized fields | shared/recommend.ts |
| cell_recommendations | `MitosisDetection[]` with p ≥ sensitivity threshold | shared/recommend.ts |
| recommendation_ranks | `rank` field on each Region (1 = highest priority) | shared/recommend.ts |
| verbal_explanations | `string` per region, template-generated | shared/recommend.ts › explain() |
| selected_local / selected_hpf / selected_cell / selected_next_hpf | ids in React state | src/App.tsx |
| local_view / hpf_view / cell_view | viewport `{cx,cy,zoom}` + level | src/viewer/Viewer.tsx |
| mitosis_judgment | `'mitotic' | 'non_mitotic'` per cell, persisted | server/index.ts, src/components/CellPanel.tsx |
| evidence_request | button click "Explain" | src/components/CellPanel.tsx |
| evidence_card | `{probability, confidence:'high'|'medium'|'low', saliencyUrl, cropUrl}` | server/evidence.ts, src/components/EvidenceCard.tsx |
| recommendation_settings | `{wCells,wProlif,wMitosis,sensitivity}` | shared/types.ts, src/components/SettingsPanel.tsx |

## Transformations
| # | actor op | implementation |
|---|---|---|
| P1 | tool decompose | server/pipeline.ts `decomposeScan` (sharp tiles) |
| P1 | model_1 extract | server/pipeline.ts `extractCellCounts` → callModel (nuclei counting prompt) |
| P1 | model_2 evaluate | `evaluateProliferation` → callModel (proliferation prompt) |
| P1 | model_3 evaluate | `evaluateMitosis` → callModel (mitosis detection prompt) |
| P1 | tool compose | shared/recommend.ts `composeCriteria` |
| P1 | tool select | `selectRecommendations` |
| P1 | tool rank | `rankRecommendations` |
| P1 | tool translate | `explain` (verbal explanations) |
| P2 | human select (local) | click local box / list item in overview → Viewer animates (tool translate) |
| P2 | human select (HPF) | click HPF box in local view → zoom to HPF (tool translate) |
| P3 | human select cell → tool translate → human evaluate | click cell marker → close-up; Mitotic / Not mitotic buttons |
| P4 | human select (Explain) → tool compose | `GET /api/scans/:id/evidence/:cellId` → EvidenceCard |
| P5 | human specify → tool select → tool rank | sliders in SettingsPanel → client-side recompute (versions `_2`) |
| P6 | human select → tool translate | edge arrows on HPF view (adjacent field) + numbered cues (ranked HPFs) |

Model steps run in batches of tiles (one prompt template per operation; batches only for size), concurrency 3. Progress is polled and shown per step; failed steps can be retried.

## Choices left open (defaults taken)
- Hierarchy: HPF = one 512 px tile; Local region = 2×2 tiles (1024 px); top 5 local regions, non-overlapping; HPFs ranked within the scan and grouped under locals.
- Default weights 1/1/1, sensitivity 0.5.
- Layout: left sidebar (settings, recommendations list, criteria table), center viewer, right panel (cell / evidence).
