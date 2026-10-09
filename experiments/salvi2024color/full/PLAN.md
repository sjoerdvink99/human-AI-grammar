# PLAN — System X (interactive continuous-colormap design)

Design loaded from `design.json` (6 processes, no references, no images).
Every transformation in the design is a `[human …]` or `[tool …]` step; there is **no `[model …]` step**.
The "tool" actor is described as "a web-based colormap design tool with simulated annealing optimization",
so all tool steps are deterministic/stochastic code in the browser (the optimizer is stochastic but not a learned model).
Consequently no LLM call is needed; see NOTES.md for how that interacts with the Claude-CLI instruction.

## Stack (empty repo → proposed default, taken without waiting)

- Vite + React 18 + TypeScript, plain CSS, no UI or color libraries (color math written in `src/lib/color.ts`).
- Optimizer runs in a Web Worker (`src/lib/optimizer.worker.ts`) so the UI shows loading states.
- Vitest for unit tests of color math, optimizer, metrics, export.
- Persistence: `localStorage` (settings, preference shelf, working curve, history).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| settings | `Settings` record | lightness profile (increasing/decreasing/diverging/free), L* range, max chroma, smoothness, uniformity, #control points, iterations, #suggestions | `src/types.ts`, `src/components/SettingsPanel.tsx` |
| preferences (`*`) | `Preference[]` | `{id, color hex, position 0..1, extent 0..1}` blocks on the shelf | `src/types.ts`, `src/components/PreferenceShelf.tsx` |
| pref_curve | `Curve` (tabular) | evenly spaced control points `{t, L, a, b}` in CIELAB, origin `pref_curve` | `src/types.ts`, `src/App.tsx` |
| pref_colormap | `Colormap` (visual) | 256 sRGB hex samples rendered as gradient | `src/lib/colormap.ts`, `src/components/Gradient.tsx` |
| candidate_curves (`*`) | `Curve[]` | control points of ideation suggestions | `src/components/IdeationGallery.tsx` |
| candidate_colormaps (`*`) | `Colormap[]` | gradients of suggestions | same |
| selected_curve | `Curve` | the working curve once a candidate is chosen (origin `selected_curve`) | `src/App.tsx` |
| selected_colormap | `Colormap` | its gradient | `src/App.tsx` |
| color_position | `number` (selection, spatial) | hovered t on the scale | `src/components/WorkingColormap.tsx` |
| color_options (`*`) | `ColorOption[]` | hue ±15°/±30°, chroma ±15 alternatives of the colour at t | `src/lib/adjust.ts` |
| chosen_color | `ColorOption` | the swatch the designer clicks | `WorkingColormap.tsx` |
| sample_field | `ScalarField` (tabular) | 2-D grid of scalars (built-ins + CSV upload) | `src/lib/fields.ts` |
| perceptual_metrics | `Metrics` (numeric) | per-sample L*, chroma, ΔE2000 speed; summary: length, uniformity CV, monotonicity, CVD lengths, smoothness | `src/lib/metrics.ts` |
| metric_charts (`*`) | SVG line charts | L*(t), ΔE speed(t), chroma(t) | `src/components/MetricChart.tsx` |
| test_previews (`*`) | canvases | sample fields colored with the map | `src/components/InspectPanel.tsx` |
| cvd_preview | gradients | protan/deutan/tritan (Machado 2009) + grayscale | `InspectPanel.tsx` |
| export_request | `ExportRequest` record | format (CSV/JSON/ParaView XML), points (control points or N resampled), range (0–1 / 0–255) | `src/components/ExportPanel.tsx` |
| rgb_control_points | table | `t, r, g, b` rows, shown, copyable, downloadable | `src/lib/export.ts` |

## Transformations (process order)

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | human specify | drag swatches onto the shelf, move/resize/recolor blocks | `PreferenceShelf.tsx` |
| P1 | tool generate | `generateFromPreferences()` simulated annealing from a preference-derived init | `src/lib/optimizer.ts` via worker |
| P1 | tool translate | `renderColormap(curve)` → 256 hex samples | `src/lib/colormap.ts` |
| P2 | human modify | same shelf editing after a curve exists (marks shelf "changed") | `PreferenceShelf.tsx` |
| P2 | tool modify | `reoptimize()` starting from previous curve with preservation term; "Re-optimize" button; loop | `optimizer.ts` |
| P3 | tool generate | `ideate()` N runs from random seeds/inits, no preferences | `optimizer.ts` |
| P3 | tool translate | `renderColormap` per candidate | `colormap.ts` |
| P3 | human select | click a candidate in the gallery | `IdeationGallery.tsx` |
| P4 | human select | hover over working gradient → color_position | `WorkingColormap.tsx` |
| P4 | tool generate | `colorOptions(curve, t)` | `src/lib/adjust.ts` |
| P4 | human select | click an option swatch → chosen_color | `WorkingColormap.tsx` |
| P4 | tool translate | `optionToPreference()` adds block to shelf → preferences_3 | `adjust.ts` |
| P4 | tool modify | `reoptimize()` → selected_curve_2, selected_colormap_2 | `optimizer.ts` |
| P5 | human modify | drag control points in a*b* plane and L*(t) chart (draft curve_3, gradient unchanged) | `ControlPointEditor.tsx` |
| P5 | tool translate | `editsToPreferences()` edited control points → shelf blocks (preferences_4) | `adjust.ts` |
| P5 | tool modify | `reoptimize()` with strong preservation → curve_4, colormap_3 | `optimizer.ts` |
| P6 | tool evaluate | `evaluate(curve)` | `src/lib/metrics.ts` |
| P6 | tool translate | metric charts, field previews, CVD previews | `InspectPanel.tsx` |
| P6 | human specify | export form | `ExportPanel.tsx` |
| P6 | tool translate | `toRgbControlPoints()` + serialisers | `src/lib/export.ts` |

## Images
None in the design.

## Open choices and defaults taken
- Layout: single page; left sidebar = settings + version history; main column = shelf → working colormap → control-point editor → ideation gallery → inspect/export.
- One "working curve" slot shared by pref_curve and selected_curve (tagged with its origin), so P4/P5/P6 can act on either.
- Selecting an ideation candidate clears the shelf (ideation is "without preferred colors"); the previous state stays in history.
- Re-optimization is triggered by explicit buttons (P2) and automatically after an adjustment pick (P4) or a drag end (P5).
- Colour space: CIELAB (D65) with Catmull-Rom interpolation; ΔE = CIEDE2000.
