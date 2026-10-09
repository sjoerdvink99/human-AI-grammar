# PLAN — System X

The design (`design.json`) has no goal, descriptions, representation notes, references or images.
All meaning below is inferred from the nine expressions. Per the experiment instructions the plan is
not confirmed interactively; the recommended defaults are taken.

## Interpretation

Two independent tracks (no connection between processes 1–5 and 6–9), implemented as two modes of
one app:

* **Write mode** (processes 1–5): a text document (`r2`) is generated from a prompt, then refined by
  (2) rewriting one selected span, (3) a document-wide edit focused on several selected spans,
  (4) a free global instruction, (5) a deterministic two-step "Finalize".
* **Draw mode** (processes 6–9): an SVG drawing. The model writes SVG code (`r12`, formal), a tool
  sanitizes it, a tool renders it (`r13`, visual). The human draws rectangles on the rendering
  (`r14`/`r18`, spatial selections) and writes an instruction; the model edits the code; it re-renders.
  Process 9 re-applies the previous instruction (`r17`) to newly selected regions.

## Representations

| id | role / medium | contents (inferred) | file |
|---|---|---|---|
| r1 | instruction language | prompt describing the text to write | public/app.js `state.write.r1` |
| r2 (v1..v6) | artifact language | the document (Markdown text); all versions kept in history | `state.write.r2` versions |
| r3 | selection language | one selected span (text + offsets) | `state.write.r3` |
| r4 | instruction language | how to rewrite the span | input field |
| r5 | instruction language | composed prompt: document + span + r4 | server/tools.js `composeSpanPrompt` |
| r6 | artifact language | replacement text for the span | model output |
| r7 | instruction language | instruction for a multi-span edit | input field |
| r8* | selection language | several selected spans | `state.write.r8` |
| r9 | instruction language | composed prompt: document + r7 + spans | `composeMultiSpanPrompt` |
| r10 | instruction language | global instruction for the whole document | input field |
| r11 | instruction language | prompt describing the drawing | `state.draw.r11` |
| r12 (v1..v5) | artifact formal | SVG source code | `state.draw.r12` versions |
| r13 (v1..v4) | artifact visual | rendered SVG (sanitized, in an `<img>`/inline) | canvas panel |
| r14*, r18* | selection spatial | rectangles in SVG viewBox coordinates | overlay |
| r15, r17 | instruction language | instruction for the region edit | input field |
| r16, r19, r21 | instruction language | composed prompt: SVG + regions (+ elements inside) + instruction | `composeRegionPrompt` |
| r20 | instruction language | r17 translated into a reusable "repeat" instruction | `translateRepeatInstruction` |

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | [model generate]~ r1→r2_1 | POST /api/write/generate → `generateText` |
| 2 | [human select] | mouse selection in the document (single span mode) |
| 2 | [human specify] | "Rewrite selection" instruction field |
| 2 | [tool compose] r5 | `composeSpanPrompt` |
| 2 | [model modify]~ r6 | POST /api/write/rewrite-span → `rewriteSpan` |
| 2 | [tool compose] r2_2 | `spliceSpan` (deterministic splice, with preview/accept) |
| 3 | [human specify] r7 | "Edit with focus" instruction field |
| 3 | [human select] r8* | add multiple spans to a list |
| 3 | [tool compose] r9 | `composeMultiSpanPrompt` |
| 3 | [model modify]~ r2_3 | POST /api/write/edit-spans |
| 4 | [human specify] r10 + [model modify]~ | POST /api/write/global-edit |
| 5 | [tool modify] ×2 | `cleanupText` then `numberHeadings` (POST /api/write/finalize) |
| 6 | [model generate]~ r12_1 | POST /api/draw/generate |
| 6 | [tool modify] r12_2 | `sanitizeSvg` |
| 6 | [tool translate] r13 | client rendering of sanitized SVG |
| 7 | select regions → specify → compose → model modify → translate | /api/draw/edit (order: regions first) |
| 8 | specify → select regions → compose → modify → translate | same endpoint, instruction-first; r17 retained |
| 9 | [tool translate] r17→r20, select r18_2, compose, modify, translate | "Repeat last edit on new regions" |

## Open choices (defaults taken)

* Stack: Node 20 + Express backend, vanilla JS/HTML/CSS frontend (no build), `node:test` tests.
* Model provider: `claude -p --output-format json` without CLAUDECODE, behind `callModel()` in server/model.js.
* Persistence: in-browser only (localStorage), version history per artifact.
* Layout: two tabs (Write / Draw); main artifact centre, controls in a side panel, version history list.
* `~` handling: loading spinners, regenerate buttons, output validation (non-empty text / parseable SVG),
  preview-and-accept for span rewrites.
