# NOTES — decisions the design did not determine

The design fixes the six processes, their actors, operations and representations. Everything below
was my choice.

## Stack and infrastructure
- **Stack**: one npm package. Node 20 + Express backend run with `tsx`; Vite + React 18 + TypeScript frontend; `sharp` for image work; `multer` for uploads. No state library: React state in `App.tsx`.
- **Shared logic**: the deterministic recommendation steps (`compose/select/rank/translate`) live in `shared/recommend.ts`. The server runs them in process 1 and the client re-runs them in process 5, so slider changes update instantly with no round trip.
- **Model provider**: `server/model.ts › callModel` is the only model entry point. It spawns `claude -p <prompt> --output-format json --json-schema <schema> --system-prompt <role> --model sonnet --tools Read --allowedTools Read --add-dir <tiles dir>`, with `CLAUDECODE` removed from the environment. It reads `structured_output` and falls back to extracting JSON from `result`. **Image passing**: the prompt lists tile file paths and the CLI opens them with its Read tool. I couldn't send base64 images because `--input-format stream-json` requires `--output-format stream-json`, and the brief asks for `json`.
- **Model roles**: model_1, model_2 and model_3 have separate system prompts and output schemas in `server/pipeline.ts`. All three are vision-language prompts to the same CLI model. They stand in for the segmentation and classification CNNs the design describes.
- **Batching**: each model operation uses one prompt template, but tiles are sent in batches of 6 with up to 4 batches running at once. A failed batch is retried once. The three model steps run in sequence, in design order.
- **Output validation**:
  - Every requested tile must appear in the output, or the batch fails and is retried.
  - Counts are clamped to integers ≥ 0 and probabilities to [0, 1].
  - Mitosis coordinates outside the tile are dropped.
  - **Coordinate snapping (my addition)**: model_3 coordinates are snapped to the darkest blob within 22 px, because LLM pixel localisation is imprecise. This is post-processing inside the model_3 step, not a separate design step.
- **Persistence**: files under `data/scans/<id>/`: `scan.png`, `view.jpg` (display copy), `tiles/`, `analysis.json`, `judgments.json` and `evidence/`. Results are cached, so a scan is analysed only once.
- **Input data**: no real whole-slide image was available offline. I added a seeded procedural H&E-like slide generator (`server/synth.ts`): eosin stroma, density-varying nuclei, ~30 mitotic figures (metaphase bars, anaphase pairs, clumped prometaphase) and mimics (lymphocytes, apoptotic bodies). Uploads of any PNG/JPEG also work, downscaled to ≤ 4096 px. There's no pyramidal or deep-zoom format: the whole image is one `<img>`.
- **Progress reporting**: the client polls the pipeline status every 1.5 s. There's no streaming.

## Data formats and parameters
- **Tiles**: tile = High-Power Field = 512×512 px, ids `c{col}r{row}`.
- **Local regions**: 2×2 tiles (1024 px), chosen greedily so they don't overlap, at most 5.
- **HPF recommendations**: the top 15 tissue tiles by score. Ranks are global (1 = highest score); each HPF is linked to the Local region that contains it.
- **criteria**: a table with one row per tile: nuclei count, proliferation, a list of mitosis probabilities, and a tissue flag. I chose to keep the weights out of `criteria` (they live in `recommendation_settings`), because the design leaves `criteria_1` unchanged in process 5.
- **Score**: weighted mean of nuclei count (normalised by the maximum), proliferation probability, and mitosis count above the threshold (normalised by the maximum). Non-tissue tiles score 0.
- **Defaults**: weights cells 0.5, proliferation 0.5, mitosis 1.0; sensitivity 0.5.
- **Sensitivity**: maps to a probability threshold `0.9 − 0.8·sensitivity`, so 0.5 gives p ≥ 0.5.
- **verbal_explanations**: templates, not model output, because the design makes this a `tool translate` step. Example: "Top priority: 6 suspected mitotic figures; dense cellularity (~710 nuclei per field); high proliferation probability (0.92)." Thresholds:
  - cellularity relative to the slide mean: dense ≥ 1.25×, average ≥ 0.8×
  - proliferation: high ≥ 0.66, moderate ≥ 0.33
  - rank 1 is "Top priority", ranks 2–3 "High priority"
- **evidence_card**:
  - probability = the model_3 probability
  - confidence = high when |p − 0.5| ≥ 0.35, medium when ≥ 0.2, otherwise low
  - saliency map: the CLI model has no gradients, so I compute a deterministic one from chromatin darkness and hematoxylin hue, weighted by a Gaussian around the detection, drawn as a jet colormap over a 96 px crop
  - model_3's short free-text note about the candidate is also shown
- **mitosis_judgment**: `mitotic` | `non_mitotic`. Clicking the active button again clears it. Judgments are stored per detection id and persisted.
- **recommendation_settings versions**: a "v{n}" counter on the recommendations list shows each recompute (`_1 → _2 …`), and a "reset" link restores the defaults. Earlier versions aren't kept for comparison; the design doesn't ask for that.

## Layout, styling and interaction
- **Layout**: three columns on a dark UI.
  - Left: AI toggle, ranked recommendation list, sliders, collapsible sortable criteria table with bars.
  - Centre: the viewer, with a breadcrumb trail (Overview › Local #n › HPF #n › Cell).
  - Right: context for the current level (overview hint, region explanation, the HPF's cell list, the cell panel).
- **Viewer**: CSS-transform viewport with SVG overlays in scan coordinates. Navigation steps animate a 650 ms zoom and centre. Manual drag-to-pan and wheel zoom are always available, as basic viewer behaviour.
- **Overlay colours**:
  - Local regions: orange boxes with rank badges, shown only at overview level.
  - HPFs: blue boxes with rank badges, shown at local level; HPFs outside the chosen Local region are faded.
  - Suspected cells: yellow circles with a % label. Judged cells turn red (mitotic) or grey and dashed (not mitotic).
- **"Enabling AI recommendations"**: a checkbox, on by default. Turning it off hides every overlay.
- **Process 3 close-up**: selecting a cell always zooms to a 120 px close-up and opens the judgment controls. Cells can be selected on the image or from the right-panel list.
- **Process 6 navigation**:
  - Semi-transparent edge bars appear only where an adjacent tile exists. Adjacent fields can be non-recommended tiles.
  - A "Jump to HPF" bar of numbered buttons (the HPF ranks) sits at the bottom of the viewer, with the explanation as a tooltip.
- **Pipeline view**: a progress card lists the 8 steps with tile counts, a spinner, and a Retry button if a step fails.
- **Header**: a "confirmed mitoses" counter (count of `mitotic` judgments). This is a display only, not a new step.

## Verification performed
- `tsc --noEmit` passes and `vite build` succeeds. 5 unit tests for the tool steps pass (`npm test`).
- I ran the real pipeline on synthetic scan seed 7: 24 tiles, about 30 s in total, 44 mitosis candidates. The models' notes describe the images ("dark bars in clear halo"), so they did read the tiles.
- `scripts/walkthrough.mjs` drove processes 2–6 in headless Chromium:
  - selected a Local region, then an HPF, then a cell
  - judged the cell and opened its evidence card
  - used an edge arrow and a numbered cue
  - moved the sensitivity slider, which changed the cells shown from 33 to 37
- Every transformation in the design is reachable in the UI.

## Did the design remind me of a published system?
Yes. It closely matches **NaviPath** (Gu et al., "Augmenting Pathologists with NaviPath: Design and Evaluation of a Human-AI Collaborative Navigation System", CHI 2023). Hierarchical Local / High-Power Field / Cell recommendations, sliders for the importance of criteria, navigation shortcuts and explanations of AI findings are its defining features. The evidence card also resembles the explanation features of the same group's earlier **xPath** work.

Choices influenced by that memory rather than by the design:
- A Local region as a group of several HPFs, with HPFs numbered and nested under their Local region.
- Showing only one level's recommendations at a time (Local boxes at overview, HPF boxes at local level, cells at HPF level).
- The bottom bar of numbered cues and the edge arrows as concrete widgets. The design names "numbered navigation cue" and "viewport edge", but not how they look.

I didn't recall NaviPath's exact colours, sizes, thresholds, models or explanation wording, so those, along with everything else above (stack, synthetic slides, LLM prompts, scoring formula, saliency approximation, dark layout), are my own choices. I didn't consult the paper or any outside material.
