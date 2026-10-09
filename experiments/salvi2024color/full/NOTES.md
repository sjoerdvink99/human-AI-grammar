# NOTES — decisions the design did not determine

## About the "model steps" instruction
The task asked for every model step to call the local Claude Code CLI (`claude -p --output-format json`)
behind one swappable function. **The design contains no `[model …]` step.** All 20 transformations are
`[human …]` or `[tool …]`, and the description defines the tool as "a web-based colormap design tool with
simulated annealing optimization". Adding an LLM would add steps the design doesn't have. So the app has
no backend and makes no Claude CLI call. All stochastic tool steps go through one module,
`src/lib/tool.ts` (`toolGenerate`, `toolModify`, `toolIdeate`), so the optimiser can be swapped in one place.
For the same reason there are **no model prompts**.

## Stack and libraries
- Vite 5 + React 18 + TypeScript, plain CSS, Vitest. No colour, chart or UI libraries. CIELAB, CIEDE2000,
  gamut clipping and CVD simulation are written by hand in `src/lib/color.ts`.
- The optimiser runs in a Web Worker. Progress is reported to a status line in the header.
- Persistence: `localStorage` stores settings, the shelf, the working curve, its origin, and up to 30 versions.

## Data formats and representations
- **settings**: lightness profile (increasing / decreasing / diverging / free), min/max L\*, max chroma, smoothness
  weight, uniformity weight, number of control points (4–14, default 8), annealing iterations (default 3000),
  number of suggestions (default 6). The design only says "colour-space constraints and smoothness". I chose the rest.
- **preferences**: `{id, color hex, position 0..1 (centre), extent 0..1 (width)}`.
- **curves** (pref/candidate/selected): K control points evenly spaced in t, stored as CIELAB `{t, L, a, b}`.
  I chose evenly spaced control points, CIELAB rather than another space (e.g. CAM02-UCS/OKLab), and uniform
  Catmull-Rom interpolation.
- **colormaps**: 256 sRGB hex samples, gamut-clipped by reducing chroma at constant L and hue, drawn on a canvas.
- pref_curve and selected_curve share one "working curve" slot tagged with its origin, so processes 4–6 also
  work on a colormap generated from preferences. The connection list only chains them from process 3.
- **sample_field**: four built-in 128×128 fields (Gaussian mixture, ripple, fractal value noise, ramp + sine).
  You can also upload a CSV/TSV grid. Values are normalised to 0..1.
- **color_options**: hue −30°, −15°, +15°, +30° and chroma −20, +20 at the hovered position (LCh, gamut-clipped).
- **rgb_control_points / export_request**: CSV (`t,r,g,b`), JSON, or ParaView XML. You can export the K control
  points or 16/32/64/256 resampled points, as 0–255 or 0–1 values. You can download or copy the result.

## Optimiser (tool generate / tool modify)
Simulated annealing over control-point Lab coordinates. Each move applies Gaussian noise to one control point
(20% of the time, its neighbour too). The step size scales with temperature. Cooling is geometric over the
iteration count, with Metropolis acceptance, and the best state seen is kept. The energy is a weighted sum of:
- preference match: weighted mean ΔE2000 inside each block (the block centre weighs more)
- curvature, weighted by the smoothness setting
- coefficient of variation of the local ΔE2000 speed, weighted by the uniformity setting
- a reward for total ΔE length (discriminability, capped)
- lightness-profile violations, the L\* range and a span shortfall (for diverging maps, a light centre)
- excess chroma
- sRGB gamut excess
- preservation: distance to the previous curve, used only by `[tool modify]`

The weights are hand-tuned constants (see `optimizer.ts`).
- Generate starts from the colour of the nearest preference at each control point, blended with the profile lightness. It starts at T=1.
- Modify starts from the previous curve at T=0.25 with 70% of the iterations. The preservation weight is 0.35 for shelf refinement, 0.5 for local adjustments, and 0.9 for control-point edits ("preserving as much of its structure as possible").
- Ideate runs N independent anneals from random hue-arc initial curves (random start hue, rotation and chroma), with no preferences.

## Interaction details
- Layout: one page. The left sidebar holds settings and the version history. The main column runs top to bottom: shelf → working
  colormap → control-point editor → suggestions → inspect → export.
- Shelf: drag a palette swatch (13 presets plus a custom colour picker) onto the shelf, click a swatch to add it at the largest
  free gap, or double-click the shelf. Drag a block's body to move it and its edges to resize it. Click a block to get numeric
  position/extent fields, a colour picker and Remove. A gradient strip under the shelf shows the current map aligned to the shelf.
- Process 2's loop: after the shelf changes, "Re-optimise with shelf •" becomes active. "Generate from preferences" always
  starts a fresh run. Every committed result goes into **Versions**, and clicking one reverts to it (curve and shelf).
- Selecting a suggestion clears the shelf, because ideation is "without specifying preferred colors". The previous state stays in Versions.
- Process 4: hovering over the working gradient sets color_position. An options popover appears under that point and keeps its
  position while the pointer moves down into it. Clicking an option adds a 0.1-wide block at that position (replacing a block
  already there) and re-optimises immediately.
- Process 5: points are dragged in an a\*b\* plane (background = in-gamut colours at the curve's mean L\*) and in an L\*(t) chart.
  A control-point table is also shown. While dragging, only the projection updates, and the gradient keeps the previous colormap as in the design.
  On release, the edited points become shelf blocks (width ≈ the control-point spacing) and the tool re-optimises.
- Inspect:
  - six stat tiles: ΔE length, uniformity CV, lightness monotonicity w.r.t. the chosen profile, L\* range, smoothness, worst CVD length
  - three single-series line charts with crosshair tooltips: L\*, ΔE2000 speed per 1%, chroma
  - CVD strips: Machado 2009 protan/deutan/tritan at severity 1, plus grayscale
  - sample-field previews, which can also be viewed under a CVD simulation
- Suggestions show a gradient plus a small preview on the Gaussian-mixture field.

## Styling
Neutral warm-grey background, white panels, one blue accent for primary actions, system font, 8 px radii.
Chart lines are neutral ink, and the colormap itself appears as the x-axis strip.

## Verification
- `npm test` passes 10 tests.
- `tsc -b` and `vite build` succeed.
- A headless-browser walkthrough reached every transformation of processes 1–6 with no console errors.

## Did the design remind me of a published system?
Yes. The combination of a "preference shelf" of colour blocks with positions and extents, simulated annealing,
ideation of several colormaps, hover-based hue/chroma suggestions, control-point editing and CVD/sample-field
inspection strongly reminded me of **Colormaker** (Salvi, Lu, Papka, Wang & Reda, "Colormaker: A Mixed-Initiative
Tool for Designing Continuous Colormaps", IEEE PacificVis 2024). I did not look it up, and I only remember it in general terms.

Choices that came from that general knowledge rather than from the design:
- Calling the shelf a horizontal strip aligned with the colormap scale, with resizable blocks.
- Optimising control points in a perceptual colour space and scoring smoothness, uniformity (speed
  variation) and discriminability (path length) in the energy.
- Offering CVD simulation strips and synthetic scalar fields (blobs, ripple, noise) as previews.

Everything else came from general colormap-design practice or was my own default. That includes the CIELAB/CIEDE2000
choice, Catmull-Rom interpolation, the exact energy terms and weights, the ±15°/±30° hue and ±20 chroma options,
the a\*b\* + L\* projections, the export formats, the layout and the styling. I don't know whether the original
system made the same choices.
