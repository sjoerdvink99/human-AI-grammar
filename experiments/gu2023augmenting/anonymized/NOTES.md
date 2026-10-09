# NOTES — decisions the design did not determine

The design gives six process expressions with opaque identifiers (r1…r22). It has no goal, no system or process
descriptions, no representation descriptions, no references and no images. **Everything below other than the
step structure is my choice.**

## Overall interpretation

- **Domain.** r1 is read as a large image that is too detailed to review at once. I kept the app domain-agnostic
  ("any large image": scans, maps, micrographs, photos) and called it *Tile Triage*. Sample image is a synthetic SVG
  with two planted clusters.
- **r7 / r8 / r9** (three parallel `selection spatial*` collections, consumed one after another by process 2 and 3)
  are read as **candidate regions at three zoom levels**: coarse (3×3-tile windows), medium (2×2), fine (single
  tiles). Windows slide with stride 1.
- **Process 2** = hierarchical zoom: pick coarse → crop (r13) → pick medium → crop (r15).
  **Process 3** = pick fine → full-resolution crop (r17) → human judgement (r18).
  **Process 4** = annotated snapshot (r20) of the whole image with the picked fine region (r16) and priorities (r5).
  **Process 5** = human-specified selection criteria (r21) re-run select + rank.
  **Process 6** = from the medium view, jump to any other medium candidate (r22) → updated medium view (r15_2).
- **Triggers** (no descriptions given): process 1 starts on upload (or "Use sample image"); processes 2–6 are
  user-initiated and available as soon as their input state exists.

## Representations (contents chosen)

| id | choice |
| --- | --- |
| r1 | uploaded image, normalised to PNG, auto-rotated, capped at 6000 px |
| r2 | grid tiles, 4×4 default (5×5, 6×6 selectable); tiles saved at max 320 px for the models |
| r3 | 5 named features in [0,1]: content_density, structural_detail, color_variation, irregularity, clarity |
| r4 | per-tile `interest` in [0,1] plus a one-sentence `reason` |
| r5 | per-tile calibrated `priority` in [0,1] |
| r6 | one row per tile: position, 5 features, interest, reason, priority |
| r7–r9 | windows `{level,row,col,span,score,parentId}`; score = mean r5 priority of contained tiles |
| r10 | rank within level (1 = best) + score |
| r11 | templated sentence per window: level, compass location, rows/cols, mean & peak priority, two strongest features, model_2's reason for the best tile |
| r12/r14/r16/r22 | the picked region object |
| r13/r15/r17 | server-side crops (`/api/sessions/:id/crop`), max 1400 px (1600 px for fine) |
| r18 | agree / disagree / unsure |
| r19 | heatmap / outline / both |
| r20 | PNG (image + overlay + caption drawn on a canvas) with the caption also kept as text; downloadable |
| r21 | `{minScore, topK, minFeature: {feature, value} | null}`; defaults 0.35 / 3 / none |

## Algorithms in tool steps

- **select**: coarse = global top-K windows with score ≥ minScore (and, if set, at least one tile reaching the feature
  minimum). Medium = per selected coarse parent, top-K contained windows passing the criteria; fine likewise per
  medium parent. If nothing passes at a level/parent, the single best window is kept so navigation never dead-ends
  (found necessary during testing — with the mock provider the first level was otherwise empty).
- **rank**: sort by score within each level.
- **translate (r11)**: computed for *every* window at every level, not only the selected ones, because process 5
  re-selects regions but the design carries r11_1 forward unchanged (no re-translation). This way re-selected regions
  still have descriptions without recomputing r11.
- **translate (r13/r15/r17/r15_2)**: deterministic crops with `sharp`.
- **compose (r20)**: client-side canvas; heat colours from a sequential pale-yellow → red ramp.

## Models

- Provider: one function `callModel()` (`server/model.ts`) spawning `claude -p <prompt> --output-format json`,
  with `CLAUDECODE` deleted from the env. For vision steps it adds `--allowedTools Read --add-dir <session dir>` and
  lists tile file paths in the prompt, so the CLI reads the images itself. `MODEL_PROVIDER=mock` swaps in a
  deterministic stand-in computed from pixel statistics.
- **model_1 extract** (vision): rates every tile on the five features. **model_2 evaluate** (vision): looks at
  tiles + features, gives interest + reason. **model_3 evaluate** (text only): a "calibration judge" that sees the
  grid of features, interest and reasons and outputs a spread-out priority, raising neighbours of hot tiles.
  Prompts are in `server/models.ts`.
- All three are batched: one call per operation over the whole tile collection (not one call per tile).
- Validation: answers are pulled out of the text (fences/prose tolerated), validated with zod, values clamped to
  [0,1], every tile id required; one retry with the error appended to the prompt.
- Generative handling (`~`): background job with per-step status shown in a progress view; error + Retry; a
  "Re-run analysis" button regenerates all model outputs.

## UI / interaction

- Stack: React 18 + Vite + TypeScript; Express 5 + `sharp` + `multer` + `zod` server run with `tsx`; vitest;
  Playwright for a scripted walkthrough. State in memory (sessions lost on server restart); files in `data/`.
- Layout: header; three columns — left: overview of r1 with coarse boxes + ranked coarse list with descriptions;
  centre: breadcrumb (Overview › Coarse › Medium › Fine) and the current zoomed view with child candidates drawn as
  boxes labelled `#rank · score` plus a ranked list; right: tabs Jump (process 6), Table (r6, sortable, bars,
  hover-links to the fine boxes), Criteria (process 5), Snapshots (process 4), Reviews (r18 list + JSON download).
- Overlapping windows are drawn lowest-rank first so the best-ranked region is on top and clickable.
- Optional priority heatmap overlay on the views.
- Process 5 keeps every version (v1 = defaults, v2…); the user can switch back to compare or revert. Navigation is
  kept across versions.
- Process 6 jump: if the chosen medium region is outside the current coarse region, the breadcrumb's coarse
  region becomes that medium region's parent.
- Additions not in the design (kept minimal, UI conveniences only): sample image, grid size option, reviews JSON
  download, snapshot download.

## Verification

- `npm run typecheck`, `npm test` (7 tests), `npm run build` pass.
- `scripts/walkthrough.mjs` drove all six processes in headless Chromium, once with `MODEL_PROVIDER=mock` and once
  with the real Claude CLI (process 1 ≈ 50 s: model_1 ≈ 20 s, model_2 ≈ 20 s, model_3 ≈ 10 s). Every transformation
  was reached. On the sample image the models correctly gave the planted clusters the highest priorities.

## Did the design remind me of a published system?

Yes. The structure — a large image cut into patches, several models extracting features and scoring patches,
candidate regions proposed at three levels that a human navigates from low to high magnification, a human verdict
on the finest view, and user-adjustable recommendation criteria — strongly resembles **NaviPath** (Gu et al., CHI
2023, "Augmenting Pathologists with NaviPath: Design and Evaluation of a Human-AI Collaborative Navigation System"),
an AI-assisted whole-slide-image navigation tool for pathologists; related work by the same group (xPath) also
came to mind. I did not look it up; my memory of its details is approximate.

Choices that came from that recollection rather than from the design:

- Reading r7/r8/r9 as **three magnification levels** of nested recommendations and process 2 as a zoom-in path
  (the design only shows three spatial-selection collections used in sequence).
- Treating process 5 as **user-customised recommendation criteria** (threshold, number of recommendations,
  feature requirement) rather than, say, a query.
- Reading process 6 as jumping between **sibling recommendations at the same magnification**.
- An agree/disagree style verdict for r18.

Deliberately *not* taken from it: I kept the app domain-agnostic (no pathology, mitosis or tissue vocabulary), and
the specific features, prompts, window sizes, snapshot/report design (process 4) and the layout are my own.
