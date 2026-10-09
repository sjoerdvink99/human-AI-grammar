# System X — continuous colormap designer

![Screenshot of the rebuilt app](screenshot.webp)

A mixed-initiative web tool for designing continuous colormaps: place preferred colours on a
**preference shelf**, let a **simulated-annealing optimiser** turn them into a smooth colormap, ask
for **suggestions** from scratch, make **local hue/chroma adjustments**, **drag control points** in
CIELAB, **inspect** perceptual and colour-vision-deficiency properties, and **export** RGB control points.

Built from `design.json` (Human-AI grammar design; see `PLAN.md` and `NOTES.md`).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest unit tests (colour math, optimiser, metrics, export)
npm run typecheck
npm run build
```

Everything runs in the browser; there is no backend and no model call, because every step
in the design is performed by a human or by the deterministic/stochastic tool.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Generate from preferences | `[human specify]` settings + preferences | `src/components/SettingsPanel.tsx`, `src/components/PreferenceShelf.tsx` |
| | `[tool generate]` → pref_curve | `generateFromPreferences()` in `src/lib/optimizer.ts` (worker: `src/lib/optimizer.worker.ts`, client `toolGenerate` in `src/lib/tool.ts`), called by `generate` in `src/App.tsx` |
| | `[tool translate]` → pref_colormap | `renderColormap()` in `src/lib/colormap.ts` (the `colormap` memo in `App.tsx`), drawn by `Gradient.tsx` |
| 2 Refine color preferences | `[human modify]` shelf | `PreferenceShelf.tsx` (move / resize / recolour / add / remove) |
| | `[tool modify]` (loop) | `reoptimize()` in `optimizer.ts`, `reoptimizeWithShelf` in `App.tsx` ("Re-optimise with shelf" button) |
| 3 Ideate and select | `[tool generate]` → candidate_curves* | `ideate()` in `optimizer.ts`, `suggest` in `App.tsx` |
| | `[tool translate]` → candidate_colormaps* | `renderColormap()` per candidate in `suggest` |
| | `[human select]` → selected_curve | `IdeationGallery.tsx` → `selectCandidate` in `App.tsx` |
| 4 Local color adjustments | `[human select]` → color_position | hover in `WorkingColormap.tsx` |
| | `[tool generate]` → color_options* | `colorOptions()` in `src/lib/adjust.ts` |
| | `[human select]` → chosen_color | option buttons in `WorkingColormap.tsx` |
| | `[tool translate]` → preferences_3 | `optionToPreference()` in `adjust.ts` |
| | `[tool modify]` → selected_curve_2 | `reoptimize()` via `applyOption` in `App.tsx` |
| 5 Edit control points | `[human modify]` → selected_curve_3 | drag in `ControlPointEditor.tsx` (a*b* plane and L* chart) |
| | `[tool translate]` → preferences_4 | `editsToPreferences()` in `adjust.ts` |
| | `[tool modify]` → selected_curve_4 | `reoptimize()` (start = edited curve, strong preservation) via `applyEdits` in `App.tsx` |
| 6 Inspect and export | `[tool evaluate]` → perceptual_metrics | `evaluate()` in `src/lib/metrics.ts` (sample_field from `src/lib/fields.ts`) |
| | `[tool translate]` → metric_charts*, test_previews*, cvd_preview | `MetricChart.tsx`, `FieldCanvas.tsx`, `InspectPanel.tsx` |
| | `[human specify]` → export_request | `ExportPanel.tsx` |
| | `[tool translate]` → rgb_control_points | `toRgbControlPoints()` / `serialise()` in `src/lib/export.ts` |
