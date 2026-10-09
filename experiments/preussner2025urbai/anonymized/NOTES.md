# NOTES — decisions the design did not determine

`design.json` gives seven processes as typed grammar expressions. It has no goal, no system
description, no process names or descriptions, no representation descriptions, no references
and no images. So everything below other than the step structure (which actor does which
operation, on which media, in which order, with which loops and which state is carried
forward) was my choice.

## 1. What the application is

| Open question | Decision |
| --- | --- |
| Domain / purpose | A **brief-driven visual design editor**: a designer edits an image against a written brief, then specifies the result, picks a final design from a library, and reviews it. |
| r1 (instruction language) | The **design brief**. It is constant through P1–P2 and sent with every model call in those processes. |
| r2 (artifact visual) | The **starting image**: an SVG upload, a PNG/JPEG/WebP/GIF upload wrapped in an SVG, or an item from the library. |
| r3 (label categorical)* | **Design attributes** `{facet, value}`. Facet is one of a fixed set (subject, style, palette, composition, typography, mood); value is a short label of up to 4 words written by the model. |
| r4 (evaluation numeric)* | **Importance ratings, 1–5**, one per attribute: how much the designer wants to keep that attribute. Each rating also stores its attribute, because r3 leaves the state after the human select step. |
| r5 (selection spatial) | **A rectangle** dragged on the starting image, stored in SVG viewBox units and clipped to the image. |
| r6 (instruction language) | **A local edit request** for the region. |
| r7 (artifact visual) | **The edited design** (SVG). All versions are kept, numbered v1, v2, …. |
| r8 (evaluation categorical)* | **One verdict per rated attribute**: preserved / changed / lost, plus a one-line reason. |
| r9 (artifact language)* | **3–5 suggested next edits**, each an imperative sentence that can be used directly as an instruction. |
| r10 (instruction language) | **A whole-image refinement request** (P2 has no region). |
| r11 (artifact record) | **Design spec** with fields title, purpose (fixed list), format (fixed list), audience, key attributes and notes. Key attributes are pre-filled from the attributes rated 4 or 5. |
| r12 (artifact visual)* | **The image library**: three bundled sample SVGs, every upload, and every design version that was produced (P1) or kept (P2). |
| r13 (label categorical)* | **Fit label per library image**: strong fit / partial fit / poor fit, plus a reason. |
| r14 (artifact visual) | **The final design**, picked from the library. Manual edits add versions r14_2, r14_3, …, and the last saved edit can be undone. |
| r15 (evaluation categorical) | **Verdict**: approve / revise / reject. Clicking the active verdict again clears it. |
| r16 (evaluation language) | **Free-text review comments**. |

## 2. Process wiring and triggers
- **P1:** the human starts *Extract*. Modify, evaluate and generate then run as one job, triggered by *Apply edit to region*, because no human step sits between them in the design.
- **P2:** *Refine* runs modify, evaluate and generate. The design ends P2 with a human select that returns to the r7 state, so I built it as a side-by-side **compare view** (kept version vs. candidate), with *Keep vN* on each side. *Try another refinement* regenerates a candidate from the kept version. Versions can also be made current from the history list.
- **"P1 continues from P2 through r1":** a *Start a new region edit from the current design* button. It keeps the brief, makes the current design the new r2, and clears the attributes and ratings so P1 starts over.
- **r4 carry-forward:** each version stores the ratings it was made with, and P2 uses the base version's ratings. Without this, a refinement after starting a new region edit would have no rated attributes, which I found and fixed while testing.
- **P3:** available whenever a current design exists. **P4:** needs a saved spec. **P5–P7:** can run in any order once a final design is picked, as the design's connections allow.
- **Model prompts are built only from the preceding state.** For example, `checkDesign` gets r1, r4 and r7 but not the region or the edit request, and `assignFit` gets only r11 and r12.

## 3. Visual medium under a text-only model
- The only model available is Claude through the CLI, which cannot paint pixels. So **every visual artifact is an SVG document**, and `[model modify]~` means the model returns a complete edited SVG.
- **Raster uploads** are wrapped as an `<image>` layer in an SVG. In prompts, embedded rasters are replaced by short placeholders (`raster:BASE1`). The image is written to a temp file, and the model is given read-only access to it through the CLI's `Read` tool (`--tools Read --add-dir <tmp>`) so it can see it. The model is told to keep raster layers and edit with vector elements on top. Placeholders are swapped back after the call, and invented placeholders are removed. Raster uploads are downscaled in the browser to at most 1024 px.
- **Validation of generated SVGs:** fenced or wrapped output is extracted; scripts, event handlers, `foreignObject` and external hrefs are removed; a viewBox is required; tags must be balanced. A truncated SVG is repaired by closing its open tags. If an output is still invalid, it is retried once with the error appended to the prompt, then the job fails with a visible error. Rejected outputs are logged.
- **Validation of categorical outputs:** structured output uses JSON schemas with enums, and the server filters the results again. A missing verdict or label is shown as "not assessed" / "not labelled", never guessed.

## 4. Stack, libraries, data
- Node 20 and Express 4 (the only runtime dependency). The frontend is vanilla ES modules with no build step.
- Persistence is one JSON file (`data/db.json`) holding one active project and the shared library. *New project* resets the project but keeps the library.
- Model calls run as server jobs. The client polls `/api/jobs/:id` every 0.8 s and shows step-by-step progress (spinner on the current step, ✓ on finished steps, an inline error with *Dismiss*). Only one model job runs at a time (HTTP 409 otherwise).
- `callModel()` (`server/model.js`) is the single provider function: `claude -p --output-format json --json-schema … --system-prompt …`, with the prompt on stdin, `CLAUDECODE` removed, a temp working directory, tools disabled unless rasters are involved, and a 240 s timeout. `MOCK_MODEL=1` swaps in a deterministic mock for tests and offline UI work.
- The library sent to `assignFit` is capped at the 24 most recent items, with each SVG truncated to 8 kB and at most 8 raster images attached.
- Tests use `node --test`: SVG sanitising, repair and raster round trip; region, rating and spec validation; and every model operation against the mock.

## 5. Layout and interaction
- Three tabs: **1 · Edit** (P1–P2), **2 · Spec & pick** (P3–P4), **3 · Review** (P5–P7). Each tab has a left column of numbered steps, a central stage, and (on Edit) a version history on the right. Small monospace tags (r1, r4 …) show which design identifier each panel holds.
- Ratings are five numbered toggle buttons next to each attribute chip. Chips are colour-coded by facet.
- The region is drawn with a crosshair cursor and shown as a dashed blue rectangle.
- Results appear as an image card with an attribute-check list (green preserved / amber changed / red lost) and clickable suggestions.
- The library is a card grid with coloured fit badges. It can be filtered by label and is sorted strong → partial → poor. Library items can be added and removed.
- The direct editor shows the SVG inline (parsed with DOMParser; script and foreignObject removed). You click to select an element (top-level groups with an id move as a whole), drag to move it (a `translate` transform), change its fill with a colour picker, edit text, and delete it with the button or the Delete key. *Save edit* creates a new r14 version, and *Download* exports the SVG.
- Neutral light palette with a blue accent and the system font. Everything else is not specified by the design.

## 6. Model prompts (summary; full text in `server/operations.js`)
- **extract:** a "visual design analyst" lists 5–8 attributes that matter for the brief, as facet + short value.
- **modify:** a "careful SVG illustrator" gets the brief, the rated attributes, the current SVG, the region (or "whole image"), raster rules and the request, and returns `{svg, summary}`.
- **evaluate:** a "strict design reviewer" gives exactly one verdict per numbered attribute.
- **generate:** a "design collaborator" gives 3–5 next edits, putting important attributes that were changed or lost first.
- **assign:** labels every library image by id against the spec.

## 7. Verification performed
- `npm test`: 12/12 tests pass. `npm run check`: all sources parse.
- A full API walk with the **real Claude CLI**: extract → rate → region → modify + check + suggest → refine → select → spec → assign → pick final → verdict + comments → manual edit → start a new region edit from the current design. Every step succeeded. One refinement failed SVG validation on its first try; the truncation repair and the rejected-output log were added because of it.
- Headless Chromium (Playwright, run from a scratch directory outside the repo): region dragging, the view toggle, compare + Keep, the spec/library tab, and the direct editor (drag + save) all work with no console errors. This pass also fixed a CSS bug where `[hidden]` was overridden.

## 8. Did the design remind me of a specific published system?
Not of one I can name with confidence. Parts of it look like familiar families:
- **P1–P2** (extract attributes → user weighs them → select region → local generative edit → model checks the result → model suggests next steps → iterate and compare) looks like research prototypes for **attribute-aware, region-based generative image editing** and design-feedback tools (inpainting interfaces with a mask plus a prompt, such as Photoshop's Generative Fill or InstructPix2Pix-style editors).
- **P3–P7** (write a structured spec → the model labels a collection against it → pick → approve/comment/retouch) looks like design-review or asset-management workflows, and somewhat like **fashion or product design support systems** that match designs to specifications.

Choices that came from this general background rather than from the design:
- Reading r5 as a **rectangular region on the image** for a local edit, and the P1 modify step as "edit only inside the region" (the inpainting convention). The design only says *selection spatial*.
- Reading r4 as **"importance to preserve"** for each extracted attribute, and r8 as **"preserved / changed / lost"** checks of those attributes. This comes from the idea of controllable editing that preserves attributes.
- The **side-by-side before/after compare** for P2's select step, which is common in image-editing tools.
- The **approve / revise / reject** verdict set for r15, from design-review practice.

The use of **SVG** for every visual artifact is not from any system. It follows from the experiment's constraint that only a text model (Claude CLI) is available.
