# PLAN — System X (mitosis-recommendation viewer)

The design has no goal, description, representation descriptions, references or images, so
everything below is inferred from the identifiers and the six expressions. Reading: a
histopathology **scan** is split into **tiles** (high-power-field sized); three models
count cells, score proliferation and score mitotic figures; deterministic tools turn those
into a **criteria** table and multi-level **recommendations** (local regions → HPFs → cells)
that are ranked and explained in words. A pathologist then drills down region → HPF → cell,
judges each cell, can ask for evidence, can change the recommendation settings, and can
step to the next recommended HPF.

Stack (empty repo): Python 3 + FastAPI backend (Pillow/NumPy for image tools), static
HTML/JS/CSS frontend with `<canvas>` (no build step), pytest. Model steps go through one
function `server/model_client.py::call_model`, which shells out to
`claude -p --output-format json --allowedTools Read` with `CLAUDECODE` removed. A `mock`
provider (`MODEL_PROVIDER=mock`) gives deterministic image heuristics for tests/offline.

## Representations

| id | type | contents | file |
|---|---|---|---|
| scan | artifact visual | uploaded H&E image (PNG/JPG), stored as `scan.png` | server/store.py |
| tiles | artifact visual * | grid of HPF-sized crops `{tile_id,row,col,x,y,w,h,path}` | server/pipeline.py `decompose` |
| cell_counts | artifact numeric * | `{tile_id, cell_count:int≥0}` | pipeline.py `extract_cell_counts` |
| proliferation_scores | evaluation numeric * | `{tile_id, score∈[0,1]}` | pipeline.py `evaluate_proliferation` |
| mitosis_scores | evaluation numeric * | per candidate figure `{cell_id,tile_id,x,y (scan px),score∈[0,1]}` | pipeline.py `evaluate_mitosis` |
| criteria | artifact tabular | one row per tile: position, cell_count, density pct, proliferation, n_candidates, n_above_threshold, max/sum mitosis score | pipeline.py `compose_criteria` |
| recommendation_settings | instruction record | weights (mitosis/proliferation/cellularity), mitosis threshold, region size (tiles), #regions, #HPFs, #cells | server/recommend.py `Settings` |
| local_recommendations | selection spatial * | `{id,x,y,w,h,score,tiles}` region rects | recommend.py `select` |
| hpf_recommendations | selection spatial * | `{id(tile_id),x,y,w,h,score,region_id}` | recommend.py `select` |
| cell_recommendations | selection spatial * | `{id(cell_id),x,y,score,tile_id}` | recommend.py `select` |
| recommendation_ranks | artifact numeric * | `{level,id,rank}` | recommend.py `rank` |
| verbal_explanations | artifact language * | `{level,id,text}` template sentences | recommend.py `translate` |
| selected_local / selected_hpf / selected_cell / selected_next_hpf | selection spatial | UI selection state (ids) | web/app.js `state.selected*` |
| local_view / hpf_view / cell_view | artifact visual | canvas renderings of a scan crop with overlays | web/app.js `translateView` |
| mitosis_judgment | evaluation categorical | mitotic / not mitotic / unsure per cell, persisted | store.py + app.js |
| evidence_request | selection categorical | confidence / context / comparison / tile criteria | app.js |
| evidence_card | artifact multimodal | crops + numbers + text composed server-side | server/evidence.py |

Versions: `*_recommendations_1`/`recommendation_ranks_1` (default settings) are kept when
process 5 produces `_2`; "Reset to defaults" restores v1. `hpf_view_1 → hpf_view_2` is the
viewer re-rendered at the next HPF.

## Transformations

| process | step | code |
|---|---|---|
| 1 analyse (on upload) | tool decompose | pipeline.py `decompose` |
| | model_1 extract (cell counts) | pipeline.py `extract_cell_counts` → `call_model` |
| | model_2 evaluate (proliferation) | pipeline.py `evaluate_proliferation` → `call_model` |
| | model_3 evaluate (mitosis) | pipeline.py `evaluate_mitosis` → `call_model` |
| | tool compose | pipeline.py `compose_criteria` |
| | tool select | recommend.py `select` |
| | tool rank | recommend.py `rank` |
| | tool translate | recommend.py `translate` |
| 2 drill down | human select (region) | app.js click on overview / region list |
| | tool translate → local_view | app.js `showLocal` |
| | human select (HPF) | app.js click in local view / HPF list |
| | tool translate → hpf_view | app.js `showHpf` |
| 3 judge cell | human select (cell) | app.js click on cell marker / cell list |
| | tool translate → cell_view | app.js `showCell` |
| | human evaluate | judgment buttons (M / N / U keys) → `POST /judgments` |
| 4 evidence | human select (request) | evidence buttons |
| | tool compose → evidence_card | evidence.py `compose_evidence` (`GET /evidence`) |
| 5 settings | human specify | settings form |
| | tool select / tool rank | `POST /settings` → recommend.py |
| 6 next HPF | human select | "Next HPF ▶ / ◀ Prev" in HPF view |
| | tool translate → hpf_view_2 | app.js `showHpf` |

## Choices the design leaves open (defaults taken)

- Provider: Claude Code CLI, one batched call per ~6 tiles per model step, 4 in parallel.
- Persistence: per-case folder `data/cases/<id>/` with `state.json`.
- Layout: left sidebar (overview + ranked lists + explanations), centre viewer with
  breadcrumb (Scan › Region › HPF › Cell), right panel (cell view, judgment, evidence).
  Criteria table and settings in tabs of the left sidebar.
- Process 5 has no translate step: after re-ranking, explanations are kept for
  recommendations whose id also existed in v1 and labelled "from default settings";
  new recommendations show no explanation. (Literal to the design.)
- Sample data: a synthetic H&E-like image generator (`scripts/make_sample.py`) since none given.
