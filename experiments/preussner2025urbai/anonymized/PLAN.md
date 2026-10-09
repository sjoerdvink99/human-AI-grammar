# PLAN — implementing "System X" from design.json

The design has 7 processes but no goal, no description, no process descriptions and no
representation descriptions. Every identifier's content is therefore inferred. The
reading chosen here (recommended default, taken without waiting for confirmation):

> **A brief-driven visual design editor.** A designer starts from a written brief (r1)
> and an image (r2). The model extracts the design attributes of the image; the designer
> rates how much each attribute matters, drags a region, and asks for a local edit. The
> model edits the image, checks each rated attribute against the result, and suggests next
> edits. The designer can keep refining the whole image and choose between versions.
> Afterwards the designer writes a structured spec of the finished design, the model
> labels how well every image in the library fits that spec, the designer picks a final
> design and reviews it (verdict, written comments, direct manual edits).

Because the only model available is a text model (Claude via the CLI), **visual artifacts
are SVG documents**. Raster uploads (PNG/JPEG) are wrapped in an SVG `<image>` layer; the
model sees the raster through the CLI's `Read` tool and edits by adding vector layers.

## Stack

- Backend: Node 20 + Express (plain ESM JavaScript), JSON-file persistence (`data/db.json`).
- Frontend: static HTML + vanilla JS modules (no build step), served by Express.
- Model: `server/model.js#callModel()` — the single provider function. It spawns
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the env.
- Tests: `node --test` for validation/sanitisation/state logic.

## Representations

| id | role medium | inferred contents | code |
| --- | --- | --- | --- |
| r1 `brief` | instruction language | the design brief: what the image is for | `state.brief`, `public/app.js` textarea |
| r2 `sourceImage` | artifact visual | starting image (SVG upload, PNG/JPEG upload wrapped in SVG, or a sample) | `state.sourceImage` |
| r3 `attributes` | label categorical * | design attributes `{facet, value}`; facet ∈ subject, style, palette, composition, typography, mood | `state.attributes`, `extractAttributes` |
| r4 `ratings` | evaluation numeric * | `{facet, value, importance 1–5}` per attribute (carries the attribute because r3 leaves the state) | `state.ratings` |
| r5 `region` | selection spatial | rectangle `{x,y,width,height}` in SVG viewBox units | `state.region` |
| r6 `editRequest` | instruction language | local edit instruction for the region | `state.editRequest` |
| r7 `design` (versions) | artifact visual | edited SVG; `r7_n` versions kept in `state.versions` | `state.versions`, `state.currentVersionId` |
| r8 `checks` | evaluation categorical * | one verdict per rated attribute ∈ preserved / changed / lost, plus a short reason | `version.checks` |
| r9 `suggestions` | artifact language * | 3–5 suggested next edits | `version.suggestions` |
| r10 `refineRequest` | instruction language | whole-image refinement instruction | `state.refineRequest` |
| r11 `spec` | artifact record | `{title, purpose, audience, format, keyAttributes, notes}` | `state.spec` |
| r12 `library` | artifact visual * | all images in the library (samples, uploads, every saved design version) | `db.library` |
| r13 `fitLabels` | label categorical * | one label per library image ∈ strong fit / partial fit / poor fit, plus reason | `state.fitLabels` |
| r14 `finalDesign` | artifact visual | the library image picked as final; `r14_n` after manual edits | `state.final` |
| r15 `verdict` | evaluation categorical | approve / revise / reject | `state.final.verdict` |
| r16 `comments` | evaluation language | written review | `state.final.comments` |

## Transformations

| process | step | actor op | function / component | file |
| --- | --- | --- | --- | --- |
| P1 | r1+r2 → r3* | model extract | `extractAttributes` / POST `/api/extract` | `server/operations.js` |
| P1 | → r4* | human evaluate | importance stars per attribute chip | `public/app.js` `renderRatings` |
| P1 | → r5 | human select | drag a rectangle on the image | `public/app.js` `regionSelector` |
| P1 | → r6 | human specify | edit-request field | `public/app.js` |
| P1 | → r7_1 | model modify ~ | `modifyDesign` (region mode) / POST `/api/modify` | `server/operations.js` |
| P1 | → r8* | model evaluate | `checkDesign` (runs automatically after modify) | `server/operations.js` |
| P1 | → r9* | model generate ~ | `suggestEdits` (runs automatically after evaluate) | `server/operations.js` |
| P2 | → r10 | human specify | refine field (suggestions pre-fill it) | `public/app.js` |
| P2 | → r7_2 | model modify ~ | `modifyDesign` (whole-image mode) / POST `/api/refine` | `server/operations.js` |
| P2 | → r8_2 | model evaluate | `checkDesign` | `server/operations.js` |
| P2 | → r9_2 | model generate ~ | `suggestEdits` | `server/operations.js` |
| P2 | → back to r7_1 state | human select | side-by-side compare; "Keep this version" | `public/app.js` `renderCompare` |
| P3 | r7 → r11 | human specify | spec form | `public/app.js` `renderSpec` |
| P4 | r11+r12* → r13* | model assign | `assignFit` / POST `/api/assign` | `server/operations.js` |
| P4 | → r14 | human select | click a library card → "Pick as final" | `public/app.js` |
| P5 | r14 → r15 | human evaluate | verdict buttons | `public/app.js` |
| P6 | r14 → r16 | human evaluate | comments textarea | `public/app.js` |
| P7 | r14_1 → r14_2 | human modify | direct SVG editor (select element, move, recolor, edit text, delete) | `public/editor.js` |

## Images
The design lists no images.

## Open choices and defaults taken
- Provider: Claude Code CLI behind `callModel` (required by the experiment).
- Visual medium: SVG (only option for a text-only model to *modify* images).
- Persistence: single JSON file; one active project + shared library.
- Layout: three tabs — **Edit** (P1–P2), **Spec & Pick** (P3–P4), **Review** (P5–P7).
- Triggers: evaluate and generate run automatically after each modify (no human step between them in the design).
- Loop P2 closes with the human choosing a version; earlier versions are kept for comparison.
- "Process 1 continues from process 2 through r1": "Start a new region edit" keeps the brief and uses the current design as the new starting image r2.
