# NOTES — decisions the design did not determine

The design gives only the structure: identifiers r1–r19 with roles and media, actors, and operations. It has **no**
goal, system or process descriptions, representation descriptions, references, or images. So nearly every
decision about meaning was mine. They are listed below.

## Meaning of the representations (all inferred)

| id | Design type | What I made it |
| --- | --- | --- |
| r1 | artifact visual | an uploaded **reference image** (PNG/JPEG/WebP) |
| r2 | instruction language | the **text prompt** |
| r3 | artifact visual* | a set of **generated images** (2–6, default 4), versioned (r3_1 → r3_2) |
| r4 | instruction language* | **atomic requirements** extracted from the prompt |
| r5 | artifact graph* | one **question dependency graph** per requirement (yes/no questions, parent → child edges) |
| r6 | evaluation categorical* | **yes/no answers** per image × question |
| r7 | evaluation numeric* | **score per image** = fraction of questions passed, dependency-aware |
| r8 | instruction language* | **text feedback per image** listing failed questions |
| r9 | instruction language* | a **revised prompt per image** that would fix its failures |
| r10 | selection categorical* | per-image **selected/not selected** flag |
| r11 | instruction language | the **edit instruction** (prefilled from r9 of the first selected image) |
| r12 | selection spatial* | **rectangles** drawn on the selected images |
| r13 | instruction record | **edit options**: scope (inside regions / whole image), strength (subtle/moderate/strong), preserve style |
| r14 | artifact visual | a **composite**: the selected images tiled into one canvas, so they are edited in one call and stay consistent |
| r15 | selection spatial | the **combined mask**: all regions translated to composite coordinates |
| r16 | artifact visual | the **edited composite** |
| r17 | artifact visual* | the edited composite **split back into panels** |
| r18 | evaluation categorical | **accept / reject** |
| r19 | artifact spatial | a **layout**: per image, objects with normalized bounding boxes |

## Interpretation of transformations and flow

- Process 1 starts when the user clicks **Generate** and runs all seven steps automatically (no human step in it).
- `model_2 extract` reads only the prompt (r2), even though r3 is in the state; `model_2 decompose` reads only r4.
- `model_3 evaluate` is non-generative (no `~`), so it is constrained to an enum (`yes`/`no`) via JSON schema;
  missing answers default to `no`.
- `tool_1 evaluate` = a child question passes only if it was answered yes *and* every ancestor passed.
- `tool_1 compose` = a deterministic text template, not a model.
- `model_2 modify` gets r4 + r7 + r8 only (r2 is not in that state), and returns one prompt per image.
- r9 is not consumed by any model in the design; I show it in the gallery and use it to **prefill** the edit
  instruction (r11) with a "use suggestion for imgN" button per selected image.
- `tool_2 compose` / `decompose` / `compose` interpreted as **tile → edit together → split → put back into gallery**.
  Panels are nested `<svg id="panel-<imageId>">` elements; ids inside each panel are prefixed to avoid clashes.
- If the editor drops a panel or returns invalid SVG, the whole edit is regenerated once, then reported as an error.
- `human evaluate` = Accept / Reject with before/after; Reject restores the previous version (r3_1).
- `human modify` (the loop back) = an **Edit again** button that returns to the gallery/selection state. Version
  history per image is kept (badge `v2`, `v3` …).
- Scores (r7) and suggested prompts (r9) are *not* recomputed after edits, because the loop returns to
  `r7_1`/`r9_1` unchanged. The score tooltip says it was computed at generation time.
- Process 3 is triggered by an **Extract layout** button in a Layout tab, available whenever images exist; it uses
  the current versions (r3_2 after an accepted edit). It can be re-run.
- `model_5 translate` is non-generative, so the output is a constrained schema (numbers clamped 0–1, ≤20 objects).

## Model provider and prompts

- All model calls go through `callModel()` in `server/model.ts`, which spawns `claude -p --output-format json
  --json-schema <schema> --no-session-persistence --append-system-prompt <role prompt>` with `CLAUDECODE`
  removed. The schema comes from zod (`z.toJSONSchema`) and the result is validated again with zod.
- Vision: images are rendered to PNG and the CLI is allowed only the `Read` tool so it can look at them; text-only
  steps get no tools at all.
- Five model roles have separate system prompts (`ROLE_CONFIG`): generator, prompt analyst (model_2 for extract,
  decompose and modify), visual question answerer, region editor, layout extractor. Each role can use a different
  model via env vars. Evaluator and layout roles use `--effort low`.
- Each generative step is retried once on invalid output (`withRetry`).
- Prompt texts are in `server/pipeline.ts`. Generation adds a different "variation" hint per image (composition,
  palette, stylised, …) so the set is diverse.

## Image medium

- No image-generation model is available, so **images are SVG** drawn by Claude (512×512 viewBox). They are
  sanitized (no scripts, foreignObject, event handlers, or external hrefs), validated by rendering with
  `@resvg/resvg-js`, and shown in the browser as `<img src="data:image/svg+xml…">` so they can't run code.
- Region editing works on SVG source plus a rendered PNG with dashed red mask outlines; the outlines are only in
  the PNG the model looks at, not in the SVG it edits.

## Stack, persistence, layout, styling

- Vite + React 19 + TypeScript frontend; Express 5 + `tsx` backend; one package. Vitest for unit tests of the
  deterministic steps (`tests/tools.test.ts`).
- In-memory sessions; working files go in a temp directory per session. No database or auth.
- The frontend polls the session every 1.5 s while a step runs, and shows a step list with spinners. No streaming.
- Three-column layout: inputs + pipeline status + log (left), tabs Gallery / Checks / Layout (centre), edit or
  review panel (right). Plain CSS, neutral grey with a blue accent; score bars are green/amber/red.
- The question graphs (r5) are shown as indented trees inside the answer matrix (Checks tab), not as a node-link
  diagram, because they are small forests.
- Regions are rectangles only (no brush or lasso), drawn by dragging; × removes one.
- Images without regions in "Inside regions" mode are edited as a whole; at least one region is required in that mode.

## Did the design remind me of a published system?

Not of one complete system that I could name with confidence. But **process 1 clearly reminded me of
text-to-image faithfulness evaluation methods**, especially **Davidsonian Scene Graph (DSG; Cho et al., ICLR 2024)**
and its predecessor **TIFA (Hu et al., ICCV 2023)**: an LLM breaks the prompt into atomic parts and then into
yes/no questions with dependencies, a VQA model answers them, and a score is aggregated. Feeding the failures back
into prompt rewriting also reminded me of automatic prompt-optimization loops for T2I (e.g. OPT2I, Idea2Img).
Editing several images at once in a tiled composite reminded me of the grid / "in-context" trick for consistent
multi-image editing with diffusion inpainting models. I did not recognize process 3 as part of a specific system.

Choices that came from that knowledge rather than from the design:

- r4 as **atomic requirements** (entities, attributes, relations, counts, style) and r5 as **graphs of yes/no
  questions with parent dependencies**, root = "does the entity exist" (DSG).
- r6 limited to **yes/no** and r7 as **dependency-aware fraction passed**, where a failed parent invalidates its
  children (DSG scoring).
- r8 as a list of failed questions per image, and r9 as **per-image prompt rewrites that fix failures** (prompt
  optimization loops).
- r14–r17 as **tile the selected images into one canvas + combined mask, edit once, split back** (the grid trick for
  consistency). The design only says compose → modify → decompose → compose.
- The image semantics of r1 as a **reference image** for style/subject guidance is a generic image-generation
  convention, not taken from one specific system.
- r19 as **object bounding-box layout** is my own guess at "visual → spatial"; it could also have meant depth, 3D
  layout, or segmentation masks.
