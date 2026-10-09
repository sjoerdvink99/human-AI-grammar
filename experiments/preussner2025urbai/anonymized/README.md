# System X — brief-driven visual design editor

![Screenshot of the rebuilt app](screenshot.webp)

Implemented from `design.json` (Human-AI grammar, 7 processes). See `PLAN.md` for the
interpretation and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm start            # http://localhost:5173
npm test             # unit tests (model steps run against a mock provider)
npm run check        # syntax check of all sources
MOCK_MODEL=1 npm start   # run the UI without calling Claude
```

Every model step calls the locally installed Claude Code CLI (`claude -p --output-format json
--json-schema …`, started with `CLAUDECODE` removed from the environment). The call lives in
one function, `callModel()` in `server/model.js`; replace its body to switch provider.
Optional env vars: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`, `DATA_DIR`.

State persists in `data/db.json`. Rejected model SVGs are logged to `data/rejected-outputs.log`.

## How to use

1. **Edit tab** — write a brief, choose a starting image (upload SVG/PNG/JPEG, or pick from the library), click *Extract attributes*, rate each one 1–5, drag a region on the image, describe the edit, and click *Apply edit to region*. The result shows an attribute check and suggested next edits. Then refine the whole design (click a suggestion to use it), compare the old and new versions side by side, and keep one.
2. **Spec & pick tab** — fill in the design spec, click *Label fit to spec* to have every library image labelled, select a card, and click *Pick as final design*.
3. **Review tab** — give a verdict, write comments, and edit the final design directly (click to select, drag to move, change fill or text, delete, *Save edit*).

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | `(r1 brief) + (r2 sourceImage) -[model extract]-> (r3 attributes)*` | `extractAttributes` in `server/operations.js`, `POST /api/extract` |
| P1 | `-[human evaluate]-> (r4 ratings)*` | importance buttons in `renderEdit` (`public/app.js`), `PATCH /api/project {ratings}` |
| P1 | `-[human select]-> (r5 region)` | `attachRegionSelector` (`public/app.js`), `PATCH /api/project {region}` |
| P1 | `-[human specify]-> (r6 editRequest)` | `#edit-request` textarea |
| P1 | `-[model modify]~-> (r7_1 design)` | `modifyDesign` (region mode), `POST /api/modify` → `runRound` |
| P1 | `-[model evaluate]-> (r8 checks)*` | `checkDesign`, runs automatically in `runRound` |
| P1 | `-[model generate]~-> (r9 suggestions)*` | `suggestEdits`, runs automatically in `runRound` |
| P2 | `-[human specify]-> (r10 refineRequest)` | refine textarea in `renderDesignView`; suggestions pre-fill it |
| P2 | `-[model modify]~-> (r7_2)` | `modifyDesign` (whole-image mode), `POST /api/refine` |
| P2 | `-[model evaluate]-> (r8_2)*`, `-[model generate]~-> (r9_2)*` | `checkDesign`, `suggestEdits` in `runRound` |
| P2 | `-[human select]->` back to the r7 state (loop) | compare view, *Keep vN*, `POST /api/select` |
| P3 | `(r7) -[human specify]-> (r11 spec)` | spec form (`renderSpec`), `POST /api/spec`, `validateSpec` in `server/validate.js` |
| P4 | `(r11) + (r12 library)* -[model assign]-> (r13 fitLabels)*` | `assignFit`, `POST /api/assign` |
| P4 | `-[human select]-> (r14 final)` | library card + *Pick as final design*, `POST /api/final` |
| P5 | `(r14) -[human evaluate]-> (r15 verdict)` | verdict buttons, `POST /api/final/review {verdict}` |
| P6 | `(r14) -[human evaluate]-> (r16 comments)` | comments textarea, `POST /api/final/review {comments}` |
| P7 | `(r14_1) -[human modify]-> (r14_2)` | `SvgEditor` in `public/editor.js`, `POST /api/final/edit` |
