# System X — mitosis recommendations

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). A histopathology scan is split into high-power
fields; three model steps count cells, score proliferation and score mitotic figures; tools
compose a criteria table and ranked, explained recommendations at three levels (regions →
fields → cells). The pathologist drills down, judges each cell, asks for evidence, changes
the recommendation settings and steps through recommended fields.

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/make_sample.py            # synthetic sample scan
.venv/bin/uvicorn server.app:app --port 8000       # open http://localhost:8000
.venv/bin/python -m pytest -q                      # tests (mock model provider)
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE`
unset) through `server/model_client.py::call_model`. Environment: `MODEL_PROVIDER=claude|mock`,
`CLAUDE_MODEL`, `MODEL_BATCH` (tiles per call, 6), `MODEL_PARALLEL` (4), `MAX_TILES` (48).
Analysing the 2400×1600 sample (24 fields) takes about 3 minutes with the CLI.

## Design → code

| process | transformation | code |
|---|---|---|
| 1 | `[tool decompose]` scan → tiles | `server/pipeline.py` `decompose` |
| 1 | `[model_1 extract]` → cell_counts | `pipeline.py` `extract_cell_counts` → `call_model("model_1")` |
| 1 | `[model_2 evaluate]` → proliferation_scores | `pipeline.py` `evaluate_proliferation` → `call_model("model_2")` |
| 1 | `[model_3 evaluate]` → mitosis_scores | `pipeline.py` `evaluate_mitosis` → `call_model("model_3")` |
| 1 | `[tool compose]` → criteria | `pipeline.py` `compose_criteria` |
| 1, 5 | `[tool select]` → local/hpf/cell_recommendations | `server/recommend.py` `select` |
| 1, 5 | `[tool rank]` → recommendation_ranks | `recommend.py` `rank` |
| 1 | `[tool translate]` → verbal_explanations | `recommend.py` `translate` |
| 2 | `[human select]` → selected_local | `web/app.js` `selectLocal` (overview, scan view, Regions list) |
| 2 | `[tool translate]` → local_view | `app.js` `renderView`/`drawView` (view `local`) |
| 2 | `[human select]` → selected_hpf | `app.js` `selectHpf` (local view, Fields list, criteria table) |
| 2 | `[tool translate]` → hpf_view | `app.js` `renderView`/`drawView` (view `hpf`) |
| 3 | `[human select]` → selected_cell | `app.js` `selectCell` (markers in field view, Cells list) |
| 3 | `[tool translate]` → cell_view | `app.js` `renderCell` |
| 3 | `[human evaluate]` → mitosis_judgment | `app.js` `judge` → `POST /api/cases/{id}/judgments` |
| 4 | `[human select]` → evidence_request | `app.js` evidence buttons → `requestEvidence` |
| 4 | `[tool compose]` → evidence_card | `server/evidence.py` `compose_evidence` |
| 5 | `[human specify]` → recommendation_settings | Settings tab → `applySettings` → `POST /settings`; `recommend.Settings` |
| 6 | `[human select]` → selected_next_hpf | `app.js` `stepHpf` (Next/Prev field, `[` `]`) |
| 6 | `[tool translate]` → hpf_view_2 | `app.js` `selectHpf` → `renderView` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
