# Implementation notes — decisions the design did not determine

The design gives the processes, the representations and their descriptions, and the kind of model behind each actor.
Everything below was my choice.

## Stack and infrastructure
- **Stack**: Node 20 + Express (TypeScript run with `tsx`) backend and a React 18 + Vite frontend. No UI component library and no state library: a `useReducer` store in `client/src/state.ts`.
- **Libraries**: `sharp` (cropping, image normalization, SVG validity check), `multer` (uploads), `vitest` (unit tests), `playwright` (UI walkthrough script), `concurrently` (dev).
- **Persistence**: uploaded images and patches go to `data/uploads/<id>/`. Board state (items, positions, selection, all merge rounds and sketches) is stored in browser `localStorage`. There is no database and no user accounts.
- **Port**: 3021. I moved off 3001 because an unrelated process was already using it on this machine.
- **Long-running steps** run as server-side jobs with per-step status (`server/jobs.ts`). The client polls `/api/jobs/:id` every second and shows a checklist with each step's grammar name (for example `model_4 match`). Process 2 is a single synchronous request.
- **Model calls**: one function `callModel()` (server/model.ts). It spawns `claude -p` with `--output-format json` and `--json-schema`, removes `CLAUDECODE` from the environment, uses `--no-session-persistence`, and runs in a temporary working directory. It reads `structured_output`. Each output is validated by a function passed in by the caller, and one retry is allowed. At most 4 calls run at once, with a 240 s timeout per call.
- **Distinct model roles**: each `model_n` has its own appended system prompt and default model (`server/roles.ts`). The defaults are haiku for model_1 and model_6 and sonnet for the others; env vars `MODEL_n` / `MODEL_DEFAULT` override them.

## Substituting non-LLM models with the Claude CLI (the largest departure)
The design names an image captioning model, a segmentation model, a layout-conditioned diffusion model and a U-Net style-transfer model. Only the Claude CLI was available, so:
- **model_1 (captioning)**: Claude with vision reads the PNGs through its `Read` tool (`--allowedTools Read --add-dir <upload dir>`). One batched call captions the whole image and all nine patches, so there are not 10 separate calls.
- **model_3 (segmentation)**: Claude returns prominent objects as **bounding boxes** (normalized 0–1) with a prominence score, not pixel masks. `segments` are therefore box-level.
- **model_5 (layout-conditioned diffusion)**: Claude writes an **SVG** illustration. Each placed object must stay inside its pixel box. There is no text, no scripts and no external images. The canvas is 512 px on the long side, using the reference aspect ratio for process 4/6 and a square for process 5.
- **model_6 (structure-preserving style transfer)**: Claude converts that SVG into a monochrome hand-drawn sketch SVG with the same viewBox. Neither model_5 nor model_6 produces pixel images.
- model_3 runs **in parallel** with the model_1 → model_2 chain, because it only needs the reference image. The design lists these steps in sequence, but the data dependencies allow parallel runs.

## Data formats
- `Box` = `{x, y, w, h}` normalized to [0,1], origin top-left. `arrangement` = up to 5 boxes plus the source label and the reference aspect ratio.
- `image_patches` = a 3×3 grid named top-left … bottom-right ("nine regions" comes from the design; the grid shape and names are mine).
- `descriptions` + `object_lists` are kept together as `Idea {description, objects[]}`.
- `placed_objects` / `generated_layouts` = `{label, x, y, w, h}[]`.
- images and sketches are SVG strings. They are rendered through `<img src="data:image/svg+xml…">`, so any script in them cannot run, and they are also sanitized on the server.

## Deterministic tools (my algorithms)
- **tool_1**: exact 3×3 crop with sharp after normalizing the upload (auto-rotate, max 1024 px, PNG).
- **tool_2**: keeps segments covering 1.5 %–90 % of the image, ranks by area × (0.5 + prominence), suppresses duplicates with IoU > 0.6, and keeps at most 5.
- **tool_3 expand**: seeded random variation of the arrangement. Each box is jittered by ±12 % in position and scaled by 0.75–1.25. With 30 % probability the layout is mirrored horizontally, and with 25 % probability two boxes swap positions. Variants are ranked by **mean IoU with the original**. Near-identical variants (similarity > 0.95) and near-duplicates of each other (> 0.9) are dropped, and the top 20 are kept. In process 4, idea *i* uses variant *i*.
- **tool_3 select** (process 6): the 5 highest-ranked variants not yet used in this merge round, preferring ones that differ from each other (pairwise similarity < 0.75). Used indices are tracked per round, so repeated "More sketches" requests keep producing new layouts until the variants run out.
- **tool_4 compose**: places the reference on the board in a 2-column grid. Its keyword notes go in a column to its right, and new notes are placed at the first free slot near an anchor. For recommendations the anchor is the basis notes; for manual notes it is the space below the reference. Duplicate keywords (case-insensitive) are not added again.

## Model prompts (summarized; full text in server/*.ts)
- model_1: "Caption N images… whole + nine regions… one caption per image" with a literal-description system prompt.
- model_2 extract: 8–15 conceptual keywords (objects, motifs, styles, moods, concepts), no generic words.
- model_2 expand: 8 related keywords mixing close motifs, associated concepts, contrasting ideas and stylistic directions, excluding keywords already on the board.
- model_3: 2–8 prominent objects with normalized box and prominence.
- model_4 generate (ideas): exactly three *distinct* ideas, each a 1–2 sentence description plus objects. With an arrangement, there are at most as many objects as layout slots; without one, 2–5 objects.
- model_4 match: assigns each object to one slot, at most one object per slot.
- model_4 generate (layouts, process 5): one box per object on a square canvas, considering hierarchy and balance.
- model_5 / model_6: see above.

## Validation of generative outputs
- Keywords: lowercased, list markers and punctuation stripped, max 4 words / 40 characters, deduplicated against the board. Fewer than 3 valid keywords triggers a retry.
- Captions must include `whole` and at least 5 regions. Segments need finite positive boxes, and percentages are rescaled to 0–1.
- Ideas: exactly 3 with distinct descriptions. Objects are deduplicated and capped at the slot count.
- Match and layout output: unknown objects, duplicate slots and out-of-range slots are discarded. If nothing valid remains, the call is retried.
- SVG: scripts, `foreignObject`, `<image>`, event handlers and external hrefs are stripped. The tags are then **balanced** (stray closing tags dropped, open elements closed) and duplicate attributes removed. Both problems appeared in real outputs. Finally the SVG must render with librsvg (sharp), or the call is retried.

## Layout, styling, interaction
- **Layout**: a top bar with selection status, Merge… and Reset. The mood board (a large dotted, scrollable canvas) is the main view on the left. A 440 px side panel on the right has three tabs: **1 · Import** (process 1), **2 · Keywords** (processes 2 and 3), **3 · Merge** (processes 4/5/6 and all result rounds). A legend sits in the footer.
- **Keyword notes** are sticky notes colored by source: yellow = extracted, blue = recommended, green = manual. Clicking toggles selection (check mark and dark outline), dragging moves a note, and × removes it.
- **Reference cards** have the buttons Show layout (arrangement overlay), Use layout (choose it as `selected_arrangement`, outlined in orange, one at a time), + Note (inline manual keyword, process 3) and ×.
- The **human select in process 1** happens in an analysis card before anything reaches the board. The card shows the image with arrangement boxes, collapsible captions, and keyword chips that start **unselected**, with All/None buttons. "Add to mood board" commits the selection; "Discard" drops it. Several images can be imported at once, each with its own card.
- **Process 2's** basis is the selected notes, or all notes if none are selected. Recommendations appear as toggle chips. "Suggest again" regenerates them, and added chips are removed from the list.
- **Merge** needs at least 2 selected notes. The choice between process 4 and process 5 depends only on whether a layout is chosen. Each merge creates a new **round**, and earlier rounds are kept with the newest at the top.
- **Idea cards** show the sketch by default, with a Sketch / Image / Layout toggle (Layout draws `placed_objects` as labeled boxes), then the description, the object chips and **More sketches**. The 5 extra sketches appear in a grid under the card. Clicking any draft opens a lightbox with the sketch and the image side by side.
- **More sketches** is offered only for process-4 results, because the design's process 6 needs `layout_variants_1`, which only process 4 produces.
- Visual style is neutral: system font, off-white background, navy (#23395b) primary color.

## Verification
- `npm run typecheck` and `npm run build` pass. `npm test` passes 8 tests covering tool_2, tool_3, the validators and tool_4 composition.
- All six processes ran end to end against the real CLI through the HTTP API. Process 1 took about 22 s, a process 4 or 5 merge about 1–2 min, and process 6 about 1 min.
- `scripts/ui-smoke.mjs` drove the built UI in headless Chromium through processes 1 → 2 → 3 → 4 → 6, including dragging a note. Process 5 was exercised through the API only. Its UI path is the same Merge button with no layout chosen.

## Did the design remind me of a published system?
Yes. It strongly resembles **CreativeConnect** (Choi et al., CHI 2024, "CreativeConnect: Supporting Reference Recombination for Graphic Design Ideation with Generative AI"). In that system, designers extract keywords from reference images, get recommended keywords, and use a "Merge" feature to generate recombined descriptions and sketches, with "More sketches" for a concept. The actor list (captioning model, LLM, segmentation, layout-conditioned diffusion, sketch style transfer) matches what I remember of its pipeline.

I deliberately did not look it up. Choices that may have come from that memory rather than from the design:
- Showing **sketches as the default** view of a result, with the colored "image" secondary. The design only says sketches are the final output.
- Treating the mood board as a **free-form canvas of image cards plus keyword sticky notes next to their reference**. The design says "canvas" and "alongside the image"; the sticky-note look is my recollection mixed with convention.
- Giving the **"Merge"** and **"More sketches"** controls those names. Both names actually appear in the design text, so the design supports them on its own.
- Choosing a **layout from a reference image** as an explicit, optional toggle separate from keyword selection.

Everything else came from the design or my own defaults: the algorithms for tool_2 and tool_3, the SVG-based substitutes for the image models, the prompts, the color coding, the tabbed side panel, the validation rules and the job/progress mechanism. That includes the 3×3 grid, the "three" ideas and the "five" extra sketches, which the design states explicitly. I do not remember the original's exact prompts, layout-variation algorithm or UI layout, so none of those were copied.
