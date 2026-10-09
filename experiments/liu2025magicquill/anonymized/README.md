# System X — point-and-edit image editor

Built from the Human-AI grammar design in [`design.json`](design.json) (plan in [`PLAN.md`](PLAN.md),
undetermined decisions in [`NOTES.md`](NOTES.md)).

You click on an object in an image. In **Edit with prompt** mode, you describe a change. Claude writes an
edit prompt, outlines the object, and repaints the region. You compare the result with the original and keep one.
You can rewrite the prompt and repaint again. **Remove object** mode does the same thing without a prompt.

## Run

```bash
npm start            # http://localhost:5173  (requires the `claude` CLI on PATH, logged in)
npm test             # tool-code and validation tests
npm run check        # syntax check of all modules
```

No dependencies. Node ≥ 18. Each model step takes about 5–15 seconds.

## Design → code

| process | grammar step | code |
| --- | --- | --- |
| 1 | `(r1_1)` → `[human specify]` → `r2*` + `r3` | canvas clicks `addPoint`, edit form `#editForm` — `public/app.js` |
| 1 | `[model_1 generate]~` → `r4` | `model1Generate` — `server/models.js`; called from `runPipeline` |
| 1, 3 | `[model_2 extract]` → `r5` | `model2Extract` — `server/models.js`; polygons rasterised + checked against the points by `rasterizePolygons` / `enforcePoints` — `public/tools.js` |
| 1, 3 | `[tool translate]` → `r6 r7 r8` (`r12 r13 r14`) | `toolTranslate` — `public/tools.js` |
| 1, 2, 3 | `[model_3 modify]~` → `r1_2` / `r9` / `r15` | `model3Modify` — `server/models.js`; output composited by `composite` — `public/tools.js`; `repaint` — `public/app.js` |
| 1, 3 | `[human select]` → `r1` (loop) | "Keep" buttons in *Compare & keep*, `keep` — `public/app.js`; committed versions in the *Versions* strip |
| 2 | `[human modify]` `r4_1` → `r4_2` | prompt textarea, `repaintWithEditedPrompt` — `public/app.js` |
| 3 | `(r1_1)` → `[human specify]` → `r10*` + `r11` | *Remove object* mode, `#removeForm` — `public/app.js` |

All model calls go through `callModel` in `server/llm.js` (Claude Code CLI: `claude -p --output-format json --json-schema …`,
with `CLAUDECODE` removed from the environment). Swap the provider there.

Representation validation lives in `server/schemas.js`: request records, points, bounding boxes, and SVG sanitising.

![edit and compare](docs/edit-and-compare.png)
