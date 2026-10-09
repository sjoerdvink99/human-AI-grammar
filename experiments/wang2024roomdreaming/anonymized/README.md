# System X

![Screenshot of the rebuilt app](screenshot.webp)

A structure-preserving image variation studio built from `design.json` (Human-AI grammar design).
Upload a reference image → two models extract its object layout and region map → write a brief, settings
and keywords → a model expands the brief into per-variation descriptions, code composes final prompts, and a
model renders variations (SVG) that follow the extracted structure → pick a variation, add its phrases to your
keywords, edit the brief/settings and generate the next round. Earlier rounds stay available for comparison.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT to override)
npm test
```

Requires the `claude` CLI on `PATH` (logged in). Every model step goes through `callModel()` in
`server/provider.js`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the env.
Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `DATA_DIR`.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `(r1) -> [model_1 extract] -> r2` object layout boxes | `extractLayout()` — server/pipeline.js; triggered by upload in `POST /api/session` (server/index.js `runProcess1`) |
| 1 | `-> [model_2 extract] -> r3` region polygons | `extractRegions()` — server/pipeline.js |
| 2 | `r1..r6 -> [model_3 expand]~ -> r7*` | `expandBrief()` — server/pipeline.js; `POST /api/session/:id/generate` |
| 2 | `-> [tool compose] -> r8*` | `composePrompts()` — server/pipeline.js |
| 2 | `-> [model_4 generate]~ -> r9*` | `generateImage()/generateImages()` — server/pipeline.js |
| 3 | `-> [human select] -> r10` | "Select" on a gallery card + keyword ticks — public/app.js `renderGallery/renderSelectionPanel` |
| 3 | `-> [tool expand] -> r6_2*` | `mergeSelection()` — server/pipeline.js; `POST /api/session/:id/select` |
| 3 | `-> [human modify] -> r4_2 + r5_2` | brief textarea and settings form — public/index.html / app.js |
| 3 | `-> [model_3 expand]~ -> [tool compose] -> [model_4 generate]~` (loop) | same functions via "Generate round N"; rounds kept in `session.rounds` |

Representations and validators: `server/schemas.js` (r2 `validateLayout`, r3 `validateRegions`, r4 `validateBrief`,
r5 `validateSettings`, r6 `validateKeywords`, r7 `makeValidateExpansions`, r9 `sanitizeSvg`, r10 `validateSelection`).
See PLAN.md for the representation table and NOTES.md for every decision the design left open.
