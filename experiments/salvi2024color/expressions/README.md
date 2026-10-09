# System X — Colormap Designer

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from the Human-AI grammar design in `design.json`. You can sketch
a colormap from preferred colours, or generate candidates from settings. You then refine a
candidate by pinning colours or dragging control points, evaluate it perceptually (including
colour-vision-deficiency simulation), and export RGB control points.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests of every tool step
npm run build      # type-check + production build
```

Everything runs in the browser. The design has no model steps, so no model provider is used.

Optional browser walkthrough of all six processes. Playwright is not a project dependency:
`NODE_PATH=<dir>/node_modules node scripts/walkthrough.cjs http://localhost:5173 <screenshot-dir>`
(set `PW_CHROMIUM` to point it at a specific Chromium binary).

## Design → code

| process | transformation | implementation |
| --- | --- | --- |
| 1 | `[human specify]` settings → preferences | `PreferencesView` (click track, colour pickers) → `App.specifyPreferences` |
| 1 | `[tool generate]` → pref_curve | `generatePrefCurve` — `src/tools/preferences.ts` |
| 1 | `[tool translate]` → pref_colormap | `curveToColormap` — `src/color/colormap.ts` |
| 2 | `[human modify]` preferences_1 → preferences_2 | drag handles / edit / remove in `PreferencesView` → `App.modifyPreferences` |
| 2 | `[tool modify]` → back to preferences_1 (loop) | `normalizePreferences` + regenerate curve/colormap |
| 3 | `[tool generate]` → candidate_curves* | `generateCandidates` — `src/tools/generate.ts` |
| 3 | `[tool translate]` → candidate_colormaps* | `curveToColormap` per candidate (`App.generate`) |
| 3 | `[human select]` → selected_curve + selected_colormap | gallery in `GenerateView` → `App.selectCandidate` |
| 4 | `[human select]` → color_position | click on colormap bar in `RefineView` → `App.selectColorPosition` |
| 4 | `[tool generate]` → color_options* | `generateColorOptions` — `src/tools/colorOptions.ts` |
| 4 | `[human select]` → chosen_color | swatch click → `App.chooseColor` |
| 4 | `[tool translate]` → preferences_3* | `colorToPreference` — `src/tools/refine.ts` |
| 4 | `[tool modify]` → selected_curve_2 / colormap_2 | `applyPreferences` + `curveToColormap` |
| 5 | `[human modify]` → selected_curve_3 | drag/add/remove control points in `CurveEditor` (L* profile and a*b* plane) |
| 5 | `[tool translate]` → preferences_4* | `curveToPreferences` — `src/tools/refine.ts` |
| 5 | `[tool modify]` → selected_curve_4 / colormap_3 | `rebuildFromPreferences` + `curveToColormap` → `App.modifyCurve` |
| 6 | `[tool evaluate]` + sample_field → perceptual_metrics | `evaluate` — `src/tools/evaluate.ts`; fields in `src/tools/sampleField.ts` |
| 6 | `[tool translate]` → metric_charts*, test_previews*, cvd_preview | `EvaluateView` (`LineChart`, `BarChart`, `FieldCanvas`, CVD strips) |
| 6 | `[human specify]` → export_request | export form in `EvaluateView` |
| 6 | `[tool translate]` → rgb_control_points | `exportControlPoints` + `formatExport` — `src/tools/export.ts` |

State types named after the design identifiers are in `src/types.ts`.
