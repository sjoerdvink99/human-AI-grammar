# NOTES — decisions the design did not determine

The design gives only six expressions. It has no goal, system description, process
descriptions, representation descriptions, references or images. Everything below is my choice.

## Interpreting the design

- **Domain.** I read the identifiers (`pref_curve`, `colormap`, `candidate_curves`,
  `color_position`, `perceptual_metrics`, `cvd_preview`, `rgb_control_points`) as describing a
  **scientific-visualisation colormap designer**. A "curve" is a path through a perceptual
  colour space, and a "colormap" is its rendering as a gradient.
- **No model steps.** Every transformation is `human` or `tool`. The run instructions asked
  for model steps to go through `claude -p`, but there is nothing to route there. I did **not**
  add a backend or a model wrapper, because it would have no caller and would add steps the
  design doesn't have. `[tool generate]` (candidates, colour options) is deterministic, seeded
  code.
- **How processes connect.** The only state shared by all processes is `settings_1`.
  - Processes 1–2 become a separate "Sketch from preferences" mode.
  - Processes 3→4→5→6 become a Generate → Refine → Evaluate & export pipeline.
  - Process 3 starts from `settings_1` alone, so the generated candidates do **not** use the
    sketch preferences. I followed the expression literally. A real tool would probably feed
    the sketch into generation.
- **Loop in process 2.** "[tool modify] back to preferences_1" is implemented as validation:
  clamp positions, gamut-map colours, sort. After that the pref curve and colormap are
  regenerated live on every edit.
- **Process 1 vs 2.** Adding the first preference counts as "specify". Every later add, drag,
  recolour or removal counts as "modify". Both lead to the same tool chain.
- **Process 4 state.** After `[tool modify]` the design's state drops `color_position`,
  `color_options` and `chosen_color`, so the UI clears them once a colour is applied.
- **preferences_3 / preferences_4.** I treat these as one list of refinement preferences with
  a `pinned` flag.
  - Process 4 adds a pinned entry. A new pin replaces an older one within ±0.04.
  - Process 5 turns every control point into a preference. A point stays pinned if it was a
    pin before or if the human just moved it.
  - The tool-modify steps keep pinned points fixed and adjust the others.
- **Version history.** The design doesn't compare or revert versions, so there is no undo or
  history UI. Pins can't be removed either. You can only replace a pin by pinning again near
  the same position.
- **sample_field_1.** Nothing in the design produces it. It is available from the start as a
  dropdown of synthetic fields (Gaussian peaks, fractal terrain, linear ramp) plus a CSV
  upload for your own grid.
- **Evaluation trigger.** `[tool evaluate]` runs automatically whenever the Evaluate tab is
  open, and again when the curve or field changes.

## Data formats

- `settings`: kind (sequential/diverging), lightness direction, L* range, monotonic-lightness
  flag, CVD-safe flag, number of control points (3–15), number of candidates (2–12), seed.
  Defaults: sequential, dark→light, L* 20–95, both flags on, 7 points, 6 candidates, seed 1.
- `preferences`: `{id, position ∈ [0,1], lab, hex, pinned?}`.
- Curves (tabular): rows `{t, L, a, b}` in CIELAB (D65).
- Colormaps (visual): 256 sRGB samples, plus per-sample out-of-gamut flags, drawn as a canvas
  bar with dark ticks under the clipped stretches.
- `color_options`: up to 19 swatches around the colour at t:
  - a 3 × 5 grid of lightness ±8 by hue −30°…+30°,
  - plus chroma ×0.5, ×0.75, ×1.25, ×1.5,
  - all gamut-mapped and de-duplicated.
- `perceptual_metrics`:
  - uniformity: 1 − CV of the ΔE2000 steps over 64 samples,
  - discriminative power: total ΔE2000 path length,
  - lightness monotonicity: share of steps in the dominant direction, per half for diverging,
  - CVD path lengths and worst-case retention,
  - field faithfulness: Pearson correlation of |Δvalue| and ΔE2000 over 1500 random pixel
    pairs of the field,
  - out-of-gamut fraction.
- `export_request`: format (CSV, JSON, ParaView XML, matplotlib Python), number of points
  (default 9), range 0–1 or 0–255, name.
- `rgb_control_points`: rows `{t, r, g, b}`, shown as a table with swatches, plus download and
  copy buttons.

## Algorithms

- Colour science is written by hand (no library):
  - sRGB ↔ XYZ D65 ↔ CIELAB/LCh,
  - CIEDE2000 (checked against Sharma's reference pair),
  - gamut mapping by bisecting chroma at constant L* and hue,
  - CVD simulation with the Machado et al. 2009 matrices at severity 1.0, in linear RGB.
- Curve interpolation: monotone cubic (PCHIP) per channel, so lightness never overshoots
  between control points.
- Candidate generation:
  - A parametric family. Sequential maps use linear L*, a hue rotation, and a piecewise-linear
    chroma profile with a peak. Diverging maps use two hues about 180° apart that meet at a
    near-neutral centre.
  - The search samples 160 random parameter sets, picks a set that is diverse in hue, and
    hill-climbs each one for 40 steps.
  - Score = path length / 60 + 2·uniformity + 2·monotonicity − 3·clipping, plus 3·CVD
    retention when "CVD safe" is on.
  - Sequential results are then re-spaced to equal ΔE2000 arc length.
  - "Regenerate" increments the seed.
- Monotonic-lightness constraint: a clamp pass that never moves pinned points. If pins
  themselves conflict, the pins win.

## UI, layout, styling

- Single page:
  - a header with tabs ("Sketch from preferences", "1 · Generate", "2 · Refine",
    "3 · Evaluate & export") and a mini preview of the current colormap,
  - a fixed left sidebar with the settings form,
  - the main area for the active tab.
- Refine and Evaluate stay disabled until a candidate is selected. Selecting a candidate jumps
  to Refine.
- Sketch:
  - Click an empty part of the track to add a preference. It takes the colour already under
    that point, or a chosen start colour for the very first one.
  - Drag handles to move preferences. A table edits colour, position and removal.
- Generate: a responsive grid of candidate cards.
- Refine:
  - Click the colormap bar to pick a position. A diamond marks it and swatches appear below.
  - Pins show as dots on the bar and as chips.
  - Curve editor: an L*(t) chart where you drag vertically, or horizontally for interior
    points. Double-click adds a point, Alt- or right-click removes one.
  - An a*b* plane where you drag points.
  - Edits are committed (tools run) on pointer release.
- Evaluate:
  - metric cards with meters,
  - three SVG charts: ΔE step profile, L* profile, CVD path-length bars,
  - previews: the field, a Kovesi-style sine ramp, and the field under deuteranopia,
  - CVD strips for normal, protan, deutan and tritan,
  - the export form and its output.
- Neutral light theme, system font, a single blue accent (#2b5fd0).

## Libraries and tooling

- Vite 8, React 19, TypeScript (strict), Vitest. No UI, colour or charting libraries.
  Charts are hand-written SVG and previews use canvas.
- No persistence: state lives in React `useState` in `App.tsx` and is lost on reload.
- `scripts/walkthrough.cjs` is a Playwright walkthrough of all six processes. Playwright
  is not a project dependency.

## Verification

- `npm run typecheck`, `npm test` (13 tests across all tool steps) and `npm run build` all pass.
- I ran the browser walkthrough against the dev server and every transformation was reachable:
  - 2 preferences specified and modified,
  - 6 candidates generated and one selected,
  - 18 colour options generated and one pinned,
  - curve control points dragged in both charts, giving 3 pins,
  - metrics computed, previews rendered, 9 RGB control points exported,
  - no console errors.

## Did the design remind me of a published system?

Yes. Clicking a position on a colormap, choosing from suggested colours, and having the tool
rebuild the colormap with CVD-aware metrics strongly reminded me of **ColorMaker**. That is
the mixed-initiative colormap design tool by Salvi, Lu, Papka, Wang and Reda (CHI 2024),
which uses optimisation to produce colormaps that satisfy user colour preferences and stay
accessible. More generally the design reminded me of colormap tools such as CCC-Tool and
Color Crafting, and of evaluation ideas from Kovesi's perceptually uniform colormaps.

Choices that came from that background knowledge rather than from the design:

- Reading the system as a colormap tool for scientific visualisation, with "curves" in a
  perceptual colour space and "preferences" as colours pinned at positions.
- Using CIELAB with CIEDE2000, and checking perceptual uniformity, discriminative power,
  lightness monotonicity and CVD robustness. These are the usual criteria in that literature.
- Machado 2009 CVD simulation, and the CVD-safe flag that rewards CVD path-length retention
  during generation.
- Generating candidates by stochastic search with a score (an approximation of the
  simulated-annealing style optimisation I associate with ColorMaker). ColorMaker's actual
  objective and parameters are not reproduced; mine are invented.
- The Kovesi sine-ramp test image as a test preview.
- Export formats familiar from visualisation tools (ParaView XML, matplotlib).
- Diverging maps with a near-neutral light centre.

I did not look up any of these systems during the run, so where my memory of them is
inexact, the implementation follows my own choices.
