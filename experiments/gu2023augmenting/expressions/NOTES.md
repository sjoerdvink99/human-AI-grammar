# NOTES — decisions the design did not determine

The design gives six expressions and nothing else: no name beyond "System X", no goal,
description, process descriptions, representation descriptions, references or images. So
the domain itself was inferred from identifiers (`scan`, `tiles`, `cell_counts`,
`proliferation_scores`, `mitosis_scores`, `hpf_*`, `mitosis_judgment`): a tool for counting
mitoses in histopathology (H&E) scans, e.g. for tumour grading.

## Domain and data
- **scan**: one uploaded RGB image (PNG/JPG), downscaled if a side exceeds 6000 px. No
  whole-slide formats (SVS/NDPI), no pyramid tiling, no microns-per-pixel calibration.
- **tiles = HPFs**: square grid, side ≥ 400 px, sized so there are at most 48 tiles; edge
  slivers < ¼ tile are dropped. Tile ids `r{row}c{col}`. One tile is treated as one
  high-power field (no physical 0.2 mm² definition).
- **local region**: a k×k window of tiles (k = 2 by default), chosen by sliding window with
  greedy non-overlap.
- **cell_counts**: integer per tile. **proliferation_scores**: 0–1 per tile.
  **mitosis_scores**: per candidate figure `{cell_id, tile_id, x, y (scan px), score 0–1}` —
  I put candidate locations into model_3's output, because the design needs cell-level
  spatial recommendations but has no detection step that would otherwise produce them.
- **criteria**: one row per tile: cell count, density per megapixel, proliferation,
  candidate count, count ≥ 0.5, max and sum of mitosis scores.
- **recommendation_settings**: weights for mitotic activity / proliferation / cell density
  (0.6 / 0.25 / 0.15), mitosis threshold 0.5, region size 2, 3 regions, 10 top fields, ≤100 cells.
- **Scoring**: field score = weighted mean of (mitosis-score sum above threshold, normalised
  by the scan max), proliferation, and cell count (normalised by max). Region score = mean
  of its fields. HPF recommendations = top N fields plus every field inside a recommended
  region (so drilling into any region always shows fields). Cell recommendations = all
  candidates above threshold, capped.
- **recommendation_ranks**: rank 1..n within each level by score.
- **verbal_explanations**: deterministic templates (it is a `tool translate`), mentioning
  rank, mitotic candidates, proliferation and cell-count percentiles and the "main reason"
  (largest weighted component).
- **mitosis_judgment**: `mitotic | not_mitotic | unsure`; clicking the active one again
  clears it. Persisted per case.
- **evidence_request**: four categories — Model confidence (score, percentile, histogram of
  all scores, crop), Surrounding tissue (400 px crop with nearby candidates), Compare with
  other candidates (crops of candidates with the closest scores plus figures already
  judged mitotic), Field criteria (the criteria row and field rank).
- **evidence_card**: JSON with base64 PNG crops, facts, optional histogram and a sentence,
  composed server-side with Pillow.
- **Versions**: v1 recommendations (default settings) are always kept; process 5 writes
  v2 (overwritten on each Apply). "Reset to defaults" reactivates v1. Because process 5 has
  no `translate` step, explanations are not regenerated: under v2 the v1 explanation is shown
  for items that also existed in v1, labelled "(explanation from default settings)", and
  items new in v2 say they have no explanation.
- Synthetic sample: `scripts/make_sample.py` draws pink stroma, purple nuclei, dense
  clusters and dark bar/cross/clump "mitotic-like" figures. Not real tissue.

## Model steps
- One provider function `call_model(role, prompt, images)` in `server/model_client.py`;
  providers `claude` (CLI: `claude -p <prompt> --output-format json --allowedTools Read
  --add-dir <tiles dir>`, CLAUDECODE removed, stdin closed, 300 s timeout) and `mock`
  (pixel-colour heuristics, used by tests).
- Images are passed as file paths that Claude opens with the Read tool.
- Batching: 6 tiles per call, 4 calls in parallel, per model step; steps run in design order
  (model_2's prompt includes model_1's counts; model_3's includes both).
- Prompts (in `server/pipeline.py`): model_1 "cell counter… count nuclei", model_2
  "proliferation assessor… rate 0–1 considering density, enlargement, crowding,
  hyperchromasia, condensed chromatin", model_3 "mitotic-figure detector… bar/cross/clumped/
  paired dark chromatin, no nuclear membrane; centre as fractions of tile; score 0–1; low for
  apoptotic bodies/debris; ≤15 per tile". All demand a strict JSON shape.
- Validation: JSON extracted from the result (code fences tolerated); tile ids must match the
  batch; counts 0–20000 integers; scores in [0, 1]; malformed candidates dropped; a batch
  is retried once for missing tiles; tiles still missing get `null` values and a warning
  shown in a banner. The whole analysis fails only if every call fails.
- Default CLI model (no `--model`), overridable with `CLAUDE_MODEL`.

## Interaction and layout
- Three columns: left = scan overview with region boxes + tabs (Recommendations,
  Criteria, Settings); centre = main canvas viewer with breadcrumb (Scan › Region › Field)
  and Prev/Next field buttons; right = cell view, judgment buttons, evidence buttons and
  card, and a running tally of judgments.
- Process 1 starts automatically on upload; a progress bar shows the current stage.
- Selection affordances: click boxes/markers directly on the canvas (select on the spatial
  medium), or click ranked list items; criteria-table rows open a field if it is recommended.
- Overlay colours: regions orange, fields blue, cells magenta; judged cells recoloured
  green/grey/yellow. Ranks drawn as labels.
- Keyboard: `M`/`N`/`U` judge, `[`/`]` previous/next field, `Esc` goes up a level.
- Next/Prev field steps through HPF recommendations in rank order (process 6).
- Selecting a cell from the list also opens its field (and region) so the hpf_view that
  process 3 starts from is present.
- Styling: plain CSS, system font, light theme, purple accent.

## Stack
- Python 3 + FastAPI + Uvicorn, Pillow + NumPy; static HTML/CSS/vanilla JS with `<canvas>`
  (no build step); persistence as `data/cases/<id>/state.json` + `scan.png` + `tiles/`;
  analysis in a background thread with polling; pytest with the mock provider.

## Verification
- `pytest`: full flow on the synthetic sample with the mock provider (all six processes'
  backend steps), model-output validation and retry, JSON extraction.
- Real run with the Claude CLI on the synthetic sample: 24 fields, ~3 min, no warnings,
  37 candidates whose positions fall on the drawn dark figures.
- Headless-browser walk-through (Playwright): region → field → cell → judgment (M) →
  evidence card → next field → settings change → v2 lists; no console errors. Every
  transformation in the design was reachable.

## Did the design remind me of a published system?
Yes. The combination of multi-level recommendations (region → high-power field → cell),
mitosis/proliferation criteria, verbal explanations, evidence on request and pathologist
judgments reminded me of human-centred AI work on **mitotic-figure counting for tumour
grading** — specifically systems such as the explainable/human-AI collaborative mitosis
counting tools studied with pathologists (e.g. work around "Impact of AI assistance on
pathologists' mitosis counting" and recommendation interfaces that suggest regions/HPFs and
candidate cells for meningioma or breast-cancer grading). I do not remember a specific
paper's interface in detail, so I did not copy one. Choices that came from this domain
knowledge rather than from the design:
- Interpreting `tiles` as high-power fields and "local" as a group of neighbouring HPFs
  (the hot-spot / 10-HPF counting convention).
- Interpreting "proliferation" as a proliferative-activity score and mitosis morphology cues
  in model_3's prompt (metaphase bars, anaphase/telophase pairs, no nuclear membrane,
  confusion with apoptotic bodies).
- The judgment categories mitotic / not mitotic / unsure.
- Weighting mitotic activity highest when ranking fields, and the default mitosis threshold 0.5.
- The evidence categories (model confidence, surrounding tissue, comparison with other
  candidates, field criteria) are my own design, loosely inspired by example-based
  explanation in that literature.
