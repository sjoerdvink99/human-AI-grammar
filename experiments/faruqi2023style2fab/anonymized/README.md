# System X — layout zoning & instructed editing

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). A 2D room layout is
normalised, split into zones of nearby objects, each zone is matched against a
library of zone types and labelled; the user corrects labels, writes an edit
instruction, a model edits the layout, and the result is rendered to an image.
A second mode lets the user change the grouping distance and re-segment.

## Run

```bash
npm start          # http://localhost:5173  (PORT env var to change)
npm test           # node:test, model mocked (MODEL_PROVIDER=mock)
npm run check      # syntax check of all sources
```

Requirements: Node ≥ 20 and the `claude` CLI on `PATH` (logged in). No npm
dependencies. The model provider lives in one function, `callModel()` in
`src/model.js`; set `MODEL_PROVIDER=mock` for an offline echo provider,
`CLAUDE_MODEL` to choose a model, `CLAUDE_BIN` to point at another binary.

Layout JSON format (import/export): `{ "width": 8, "height": 6, "unit": "m|cm|mm|ft|in", "objects": [{ "id": "s1", "kind": "sofa", "x": 0, "y": 0, "w": 2, "h": 0.9 }] }`
(origin top-left, axis-aligned rectangles).

## Design → code

| Design identifier | Meaning here | Code |
| --- | --- | --- |
| `r1_1` artifact spatial | raw layout | `state.raw` (public/app.js), samples in `src/samples.js` |
| `r1_2` artifact spatial | normalised layout (m, snapped) | `state.layout` |
| `r1_3` artifact spatial | model-edited layout | `state.edited` |
| `r2_1` artifact record* | zone-type library | `ZONE_TYPES` in `src/zoneTypes.js` |
| `r3_1`, `r3_2` instruction numeric | grouping distance (m) | `state.threshold`, slider `#threshold` |
| `r4_1`, `r4_2` artifact spatial* | zones | `state.zones` |
| `r5_1`, `r5_2` artifact record* | ranked match records | `state.matches` (score bars) |
| `r6_1` / `r6_2` label categorical* | automatic / corrected zone labels | `state.autoLabels` / `state.labels` |
| `r7_1` instruction language | edit instruction | `#instruction` |
| `r8_1` artifact visual | rendered SVG image | `state.rendering` |
| `r9_1` label categorical* | labels after re-segmentation | `state.autoLabels`/`state.labels` when `segVersion > 1` |

| Process · step | Code |
| --- | --- |
| P1 `[tool_1 modify]` | `normalizeLayout` — src/tools.js, `POST /api/normalize` |
| P1 `[tool_2 extract]` | `extractThreshold` — src/tools.js, `POST /api/extract` |
| P1/P2 `[tool_2 decompose]` | `decomposeZones` — src/tools.js, `POST /api/decompose` |
| P1/P2 `[tool_2 match]` | `matchZones` — src/tools.js, `POST /api/match` |
| P1/P2 `[tool_2 assign]` | `assignLabels` — src/tools.js, `POST /api/assign` |
| P1 `[human modify]` | `humanModifyLabel` — label menus in the zone list (public/app.js) |
| P1 `[human specify]` | instruction textarea + “Apply edit with model” |
| P1 `[model modify]~` | `modifyLayout` (src/modelOps.js) → `callModel` (src/model.js), `POST /api/modify` |
| P1 `[tool_3 translate]` | `renderLayoutSvg` — src/tools.js, `POST /api/render` |
| P2 `[human modify]` | threshold slider + “Re-segment zones” → `resegment()` |
