# PLAN — System X (colormap design tool)

The design has no goal, description, representation descriptions, references or images.
From the identifiers (pref_curve, colormap, candidate_curves, color_position,
perceptual_metrics, cvd_preview, rgb_control_points) the system is a **colormap design
tool**: colormaps are curves through a perceptual colour space (CIELAB), rendered as
gradient bars, refined by pinning colours and dragging control points, evaluated with
perceptual metrics and colour-vision-deficiency (CVD) simulation, then exported as RGB
control points.

Every transformation is `human` or `tool`; **there are no model steps**, so no model
provider is called. (The requested `claude -p` wrapper would have no caller; see NOTES.md.)

## Stack (empty repo → proposed default, taken without waiting)

- Vite + React 19 + TypeScript, all logic client-side (every step is deterministic code).
- Colour science hand-written in `src/color/` (sRGB↔XYZ↔CIELAB/LCh, CIEDE2000, gamut
  mapping, Machado 2009 CVD simulation) — no colour library.
- Vitest for unit tests of the tool steps.
- No persistence beyond the session (optional: none).

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| settings | `Settings` record | kind (sequential/diverging), lightness range, direction, CVD-safe flag, number of control points, number of candidates, seed | `src/types.ts`, `src/components/SettingsPanel.tsx` |
| preferences* | `Preference[]` | {id, position t∈[0,1], lab, hex} — a colour the user wants at a position | `src/types.ts` |
| pref_curve, candidate_curves*, selected_curve | `Curve` (tabular) | rows of control points {t, L, a, b} | `src/color/curve.ts` |
| pref_colormap, candidate_colormaps*, selected_colormap | `Colormap` (visual) | 256 sampled sRGB colours + out-of-gamut flags, drawn as a gradient bar | `src/color/colormap.ts`, `src/components/ColormapBar.tsx` |
| color_position | `number` (spatial selection) | clicked position t on the colormap bar | `src/components/RefineView.tsx` |
| color_options* | `ColorOption[]` (visual) | swatches varying lightness / hue / chroma around the colour at t | `src/tools/colorOptions.ts` |
| chosen_color | `ColorOption` | the clicked swatch | `RefineView.tsx` |
| sample_field | `SampleField` (tabular) | 2D grid of scalar values (built-in synthetic fields or uploaded CSV) | `src/tools/sampleField.ts` |
| perceptual_metrics | `PerceptualMetrics` (numeric) | uniformity, discriminative power, lightness monotonicity, CVD retention, field faithfulness, gamut clipping | `src/tools/evaluate.ts` |
| metric_charts* | SVG charts | ΔE step profile, lightness profile, CVD discriminability bars | `src/components/EvaluateView.tsx` |
| test_previews* | canvases | sample field heatmap, sine-ramp test, plain ramp | `EvaluateView.tsx` |
| cvd_preview | canvases | colormap under protan / deutan / tritan | `EvaluateView.tsx` |
| export_request | `ExportRequest` record | format (CSV / JSON / ParaView XML / matplotlib), number of points, value range | `EvaluateView.tsx` |
| rgb_control_points | table | rows {t, r, g, b} | `src/tools/export.ts` |

## Transformations

| process | step | function / component | file |
| --- | --- | --- | --- |
| 1 | human specify preferences | click on preference track + colour pickers | `PreferencesView.tsx` |
| 1 | tool generate pref_curve | `generatePrefCurve(settings, preferences)` | `src/tools/preferences.ts` |
| 1 | tool translate pref_colormap | `curveToColormap(curve)` | `src/color/colormap.ts` |
| 2 | human modify preferences | drag / recolour / delete preference markers | `PreferencesView.tsx` |
| 2 | tool modify (loop back) | `normalizePreferences` + regenerate curve/colormap | `src/tools/preferences.ts` |
| 3 | tool generate candidate_curves | `generateCandidates(settings)` (seeded random search + hill climbing) | `src/tools/generate.ts` |
| 3 | tool translate candidate_colormaps | `curveToColormap` per candidate | `colormap.ts` |
| 3 | human select | click a candidate in the gallery | `GenerateView.tsx` |
| 4 | human select color_position | click on the selected colormap bar | `RefineView.tsx` |
| 4 | tool generate color_options | `generateColorOptions(curve, t)` | `src/tools/colorOptions.ts` |
| 4 | human select chosen_color | click a swatch | `RefineView.tsx` |
| 4 | tool translate preferences_3 | `colorToPreference(t, option)` added to pins | `src/tools/refine.ts` |
| 4 | tool modify selected_curve_2 | `applyPreferences(settings, curve, pins)` | `src/tools/refine.ts` |
| 5 | human modify selected_curve_3 | drag control points in L(t) chart and a*b* plane; add/remove points | `CurveEditor.tsx` |
| 5 | tool translate preferences_4 | `curveToPreferences(curve)` | `src/tools/refine.ts` |
| 5 | tool modify selected_curve_4 | `rebuildFromPreferences(settings, prefs)` | `src/tools/refine.ts` |
| 6 | tool evaluate | `evaluate(settings, curve, colormap, field)` | `src/tools/evaluate.ts` |
| 6 | tool translate charts/previews | chart + preview components | `EvaluateView.tsx` |
| 6 | human specify export_request | export form | `EvaluateView.tsx` |
| 6 | tool translate rgb_control_points | `exportControlPoints(curve, request)` | `src/tools/export.ts` |

## How the processes fit together (my reading)

- `settings` is set first in a sidebar, always visible and shared by all processes.
- Processes 1–2 form a **"Sketch from preferences"** mode: the user places colours at
  positions and immediately sees an interpolated colormap; editing loops back.
- Processes 3–6 form the **"Generate → Refine → Evaluate & Export"** pipeline. Process 3
  only takes `settings` (per the expression), so candidates do not use sketch preferences.
- Processes 4 and 5 may be repeated in any order; pins accumulate across rounds.

## Open choices and defaults taken

- Colour space: CIELAB with CIEDE2000 distances. Persistence: none. Layout: settings
  sidebar + four tabs. Generation: seeded random search, "Regenerate" bumps the seed.
- No images in the design.
