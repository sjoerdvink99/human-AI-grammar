# System X: product scene composer

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in [`design.json`](design.json). You upload product photos. The app cuts the
products out and generates a scene around them from a brief. Then you can refine the scene, repaint a region, rearrange the products, and
browse saved designs. You can also place the products into a scene you upload yourself.

See [PLAN.md](PLAN.md) for how the design was read and [NOTES.md](NOTES.md) for every decision the design left open.

## Run

```bash
npm install
npm start            # http://localhost:5173
npm test             # tool steps, SVG validation, layering
npm run check        # syntax check of all modules
```

The app needs the Claude Code CLI (`claude`) on the PATH and logged in. Every model step calls
`claude -p --output-format json` through one function, `callModel()` in [server/model.js](server/model.js). The function removes
`CLAUDECODE` from the child process environment. Optional environment variables: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`, `DATA_DIR`.

Because the model writes text, every "image model" in the design produces **SVG**. Product photos stay raster and
are composited pixel-for-pixel.

## Design → code

| Process | Step | Implementation |
| --- | --- | --- |
| P1 | `(r1)* → [tool_1 extract] → (r2)* + (r3_1)*` | `removeBackground` in [shared/tools.js](shared/tools.js), called by `extractProducts` in [public/app.js](public/app.js) |
| P1 | `[model_2 modify]~ r3_1 → r3_2` | `vectorizeProduct` in [server/models.js](server/models.js), `POST /api/p1/proxy`; ↻ regenerates |
| P2 | `[human specify]` r4, r5, r6, r7_1 | Brief form + drag/resize boxes in the **Layout** view |
| P2 | `[tool_1 translate]` → r8_1* | `translatePlacements` |
| P2 | `[model_1 expand]~` → r9_1 | `expandSpec` (`mode: generate`), `POST /api/expand` |
| P2 | `[tool_1 compose]` → r10_1 | `composeGeneratePrompt` |
| P2 | `[model_2 generate]~` → r11_1 | `generateScene`, `POST /api/p2/generate` |
| P2 | `[model_5 extract]` → r12_1* | `extractLayers` + `buildLayers` in [server/svg.js](server/svg.js), `POST /api/layers` |
| P2 | `[tool_1 compose]` → r13_1 | `composeComposite` |
| P2 | `[tool_1 compose]` → r14_1* | `composeRecord` + `POST /api/designs` ([server/store.js](server/store.js)) |
| P3 | `[human specify]` r4_2, r5_2, r6_2, r7_2 over r15_1 | **Edit uploaded scene** tab: upload, brief, Layout view |
| P3 | `[model_1 expand]~` → r9_2 | `expandSpec` (`mode: edit`) |
| P3 | `[tool_1 compose]` → r16_1 | `composeEditPrompt` |
| P3 | `[model_3 modify]~` r15_1 → r15_2 | `modifyScene` (raster input reaches the model through the CLI `Read` tool), `POST /api/modify` |
| P3 | `[model_5 extract]` → r17_1*, `[tool_1 compose]` → r18_1 | `extractLayers`, `composeComposite` |
| P4 | `[human specify]` r19_1, r20_1 | **Refine scene** panel |
| P4 | `[model_1 expand]~` → r9_3, `[tool_1 compose]` → r21_1 | `expandSpec` (`mode: refine`), `composeRefinePrompt` |
| P4 | `[model_3 modify]~` r11_1 → r11_2, extract → r12_2, compose → r13_2 | `modifyScene`, `extractLayers`, `composeComposite` |
| P5 | `[human select]` r22_1 | Drag a rectangle on the **Scene** view |
| P5 | `[human specify]` r23_1 | **Edit a region** panel |
| P5 | `[model_4 modify]~` r11_2 → r11_3 | `inpaintRegion`; the patch is clipped to r22 by `applyRegionPatch`, so nothing outside the region changes |
| P5 | extract → r12_3, compose → r13_3 | `extractLayers`, `composeComposite` |
| P6 | `[human modify]` r7_1 → r7_2 | Drag/resize products on the **Composite** view |
| P6 | `[tool_1 modify]` r7_2 → r7_3 | `modifyLayout` (snap to 8 px grid, clamp to canvas, keep product aspect) |
| P6 | `[tool_1 compose]` → r13_4 | `composeComposite` with the existing layers r12_3 (no model call) |
| P7 | `[human select]` r14* → r24_1 | **Gallery** tab, click a card |
| P7 | `[tool_1 extract]` → r25_1 + r26_1 | `extractRecord` |
| P7 | `[tool_1 compose]` → r27_1 | `composeLayoutGuide` (scene with numbered product boxes, downloadable) |

The strip of chips under the stage shows each design step as it runs.
