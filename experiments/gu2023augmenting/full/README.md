# System X — hierarchical AI recommendations for mitosis examination

![Screenshot of the rebuilt app](screenshot.webp)

Built from the Human-AI grammar design in `design.json`. A pathologist loads a whole-slide scan; the
system tiles it, runs three model roles (nuclei counting, proliferation, mitosis detection), and
recommends ranked Local regions → High-Power Fields → suspected mitotic cells, with explanations,
evidence cards, adjustable criteria and navigation shortcuts.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on :3001
npm test           # unit tests for the deterministic tool steps
node scripts/walkthrough.mjs <scanId>   # drives processes 2–6 in a browser (needs `npm run dev`)
```

Requires the `claude` CLI on PATH (logged in). Environment: `MODEL` (default `sonnet`),
`TILE_BATCH` (6), `MODEL_CONCURRENCY` (4), `TILE_SIZE` (512), `PORT` (3001), `CLAUDE_BIN`.

Click **New synthetic scan** (a procedural H&E-like slide) or **Upload scan** (any PNG/JPEG,
downscaled to ≤4096 px). Analysis starts automatically when a scan without results is opened; it takes
about 30–60 s with the CLI. Results are cached in `data/scans/<id>/`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 Generate hierarchical recommendations | `[tool decompose]` scan → tiles | `server/pipeline.ts › decomposeScan` |
| | `[model_1 extract]` → cell_counts | `server/pipeline.ts › extractCellCounts` → `server/model.ts › callModel` |
| | `[model_2 evaluate]` → proliferation_scores | `server/pipeline.ts › evaluateProliferation` |
| | `[model_3 evaluate]` → mitosis_scores | `server/pipeline.ts › evaluateMitosis` |
| | `[tool compose]` → criteria | `shared/recommend.ts › composeCriteria` |
| | `[tool select]` → local / hpf / cell recommendations | `shared/recommend.ts › selectRecommendations` |
| | `[tool rank]` → recommendation_ranks | `shared/recommend.ts › rankRecommendations` |
| | `[tool translate]` → verbal_explanations | `shared/recommend.ts › explainRecommendations` |
| | trigger (scan loaded) | `src/App.tsx › openScan` → `POST /api/scans/:id/analyze`; progress in `PipelineProgress` |
| 2 Navigate hierarchical recommendations | `[human select]` Local | numbered orange boxes in `src/viewer/Viewer.tsx`, list in `RecommendationList`; `App.selectLocal` |
| | `[tool translate]` → local_view | `App.fit` (animated zoom/center) |
| | `[human select]` HPF | numbered blue boxes in local view; `App.selectHpf` |
| | `[tool translate]` → hpf_view | `App.goToHpfTile` |
| 3 Inspect and adjudicate | `[human select]` cell | yellow circles on the HPF / list in right panel; `App.selectCell` |
| | `[tool translate]` → cell_view | `App.selectCell` (close-up) |
| | `[human evaluate]` → mitosis_judgment | Mitotic / Not mitotic in `CellPanel`; `PUT /api/scans/:id/judgments/:cellId` |
| 4 View evidence | `[human select]` evidence_request | “Explain AI finding” in `CellPanel` |
| | `[tool compose]` → evidence_card | `server/evidence.ts › composeEvidenceCard`; `EvidenceCardView` |
| 5 Customize recommendations | `[human specify]` recommendation_settings | sliders in `SettingsPanel` |
| | `[tool select]`, `[tool rank]` → `_2` versions | `shared/recommend.ts › recommend` re-run in `App` (`useMemo`) |
| 6 Navigate between HPFs | `[human select]` selected_next_hpf | edge arrows (`Viewer`) and numbered cues bar (`App`) |
| | `[tool translate]` → hpf_view_2 | `App.goToHpfTile` |

All model calls go through `server/model.ts › callModel` (Claude Code CLI, `claude -p --output-format json --json-schema …`, `CLAUDECODE` unset). Replace that function to change provider.
