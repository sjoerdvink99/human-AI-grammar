# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web app for sampling many melodies from a generative model, then exploring, filtering, clustering, combining and exporting them. It is built from `design.json` (Human-AI grammar design, 6 processes).

## Run

```bash
npm start          # http://localhost:5173  (PORT=… to change)
npm test           # node:test unit tests (uses MODEL_PROVIDER=mock)
npm run check      # syntax check of all modules
```

Requirements: Node ≥ 20 and the `claude` CLI on PATH. It has no npm dependencies. Model calls go through
`callModel()` in `server/model.js`, which runs `claude -p --output-format json --json-schema … --tools ""`
with `CLAUDECODE` removed from the environment. Set `MODEL_PROVIDER=mock` for a deterministic offline stand-in,
`CLAUDE_MODEL` to choose a model, or `CLAUDE_BIN` to point at another binary.

Melody notation (the `formal` medium): `C4:2 E4:2 R:1 Bb3:3`. Each token is a pitch with its octave (or a MIDI number), then `:` and a duration in 16th notes. `R` is a rest.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| P1 | `[human specify]` primer_1 + sampling_settings_1 | sidebar "Primer & sampling" (`public/index.html`, `setPrimer`/`readSamplingSettings` in `public/app.js`) |
| P1 | `[model generate]~` → monophonic_samples_1 | `generateSamples()` in `server/generate.js` → `callModel()` in `server/model.js`; UI loading/error/retry in `#generate` handler |
| P1 | `[tool modify]` → monophonic_samples_2 | `validateSamples()` in `public/shared/music.js` |
| P2 | `[tool extract]` music_metrics_1 | `extractMetrics()` (music.js), `runAnalysis()` (app.js) |
| P2 | `[tool match]` similarities_1 | `similarityMatrix()` |
| P2 | `[tool translate]` layout_1 | `mdsLayout()` |
| P2 | `[human specify]` view_settings_1 | explorer toolbar (`public/explorer.js`) |
| P2 | `[tool translate]` overview_1 | `renderOverview()` → `scatter()` (`public/views.js`) |
| P2 | `[human select]` selected_samples_1 | click / brush in `scatter()`, rows of the metrics table |
| P2 | `[tool translate]` detail_view_1 | `renderDetail()` → `pianoRoll()` |
| P2 | `[human select]` marked_samples_1 | "mark" checkboxes / "Mark selection" |
| P2 | `[tool execute]` exported_samples_1 | `exportItems()` (app.js) → `POST /api/export` → `exportSamples()` + `toMidi()` |
| P3 | `[human specify]` clustering_settings_1 | Clusters toolbar |
| P3 | `[tool assign]` cluster_labels_1 | `kMedoids()` / `agglomerative()` |
| P3 | `[tool translate]` cluster_view_1 | `renderClusters()` scatter |
| P3 | `[human select]` selected_clusters_1 | cluster chips / points |
| P3 | `[tool extract]` cluster_summaries_1 | `clusterSummaries()` |
| P3 | `[tool translate]` cluster_comparison_1 | `groupedBars()` + summary table |
| P4 | `[tool compose]` polyphonic_samples_1 | `composePolyphonic()` (`runPolyphony()` in app.js) |
| P4 | `[tool extract]` polyphonic_metrics_1 | `polyMetrics()` |
| P4 | `[tool match]` polyphonic_similarities_1 + shared_voice_links_1 | `similarityMatrix()` with voice-Jaccard, `sharedVoiceLinks()` |
| P4 | `[tool translate]` polyphonic_layout_1 | `mdsLayout()` |
| P4 | specify → translate → select → translate → select → execute | the same explorer as P2 (`polyExplorer`), links drawn in the overview |
| P5 | `[human specify]` revised_filters_1 | sidebar "Revise filters" |
| P5 | `[tool modify]` → monophonic_samples_3 | `applyFilters()`; adds a new version to "Sample sets" |
| P6 | `[human select]` primer_2 | "Use as primer" on the Exports tab |
| P6 | `[human specify]` sampling_settings_2 | same sampling form |
| P6 | `[model generate]~` → monophonic_samples_4 | `generateSamples(..., {validate:false})` |

See `PLAN.md` for the plan and `NOTES.md` for the decisions the design left open.
