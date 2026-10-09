# NOTES — decisions the design did not determine

The design gives the three expressions and nothing else. It has no goal, no system or process descriptions, no representation descriptions, no references, and no images. Everything below is my choice.

## Platform and libraries
- **Stack:** Node 20 + Express + TypeScript (run with `tsx`) on the backend. Vite + React + TypeScript and plain CSS on the frontend. No state library: React state plus a project object polled from the server.
- **Model provider:** the Claude Code CLI, called through one function, `callModel()` in `server/model.ts`. It runs `claude -p … --output-format json --model <m> --system-prompt <role prompt>` with `CLAUDECODE` removed from the environment. Calls without images run with `--tools ""`. Calls with images run with `--tools Read --allowedTools Read --add-dir <dir>`, and the prompt asks the model to Read the PNG paths. The reply is parsed as JSON and checked by a validator for each step. If the check fails, the call is retried once and the rejection reason is added to the prompt.
- **Visual medium:** the CLI cannot output pixels, so every `artifact visual` (views, image grid, edited grid) is **SVG**. `@resvg/resvg-js` rasterises SVG to PNG for model input and for the grid images. `pngjs` handles masks.
- **Spatial 3D medium:** `object_3d` is JSON listing coloured primitives (box, sphere, cylinder, cone, torus), each with position, rotation and scale. It is shown with `three` (OrbitControls) and can be exported as `.glb` (GLTFExporter) or `.json`.
- **Persistence:** `data/<id>/project.json` plus PNG/SVG files. Every round (`views_2` candidate) is kept. Runs cut off by a server restart are marked as errors on startup.
- **Models per role:** model_1 to model_3 use the model chosen on the setup form (default sonnet). model_4 uses the model in `settings` (default sonnet). model_5 is fixed to sonnet. The five roles are separated by their system prompts.

## Data formats
- `views`: `{index, azimuth, label, svg}`. N is 2–8, default 4. Views sit at evenly spaced azimuths (0/90/180/270 = front/right/back/left) at about 15° elevation, as on a turntable. Each SVG is sanitised: scripts, event handlers, `foreignObject` and external hrefs are removed, the canvas is set to 512×512, and the SVG must render.
- `view_prompts`, `meta_prompts`, `optimized_prompts`: one string per view.
- `question_graphs`: `{nodes:[{id, question, category ∈ entity|attribute|relation|count|other, parents[]}]}` with 1–20 nodes. Parents may only point to earlier nodes, which keeps the graph acyclic; other parent links are dropped.
- `answers`: `"yes" | "no"` for each question, strictly validated.
- `scores` (tool_1 evaluate): the share of questions that *pass*. A question passes if it was answered yes **and** all its parents pass.
- `meta_prompts` (tool_1 compose): a fixed template with the view, the current prompt, the score, the list of failed questions, and a rewrite instruction.
- `selected_views`: indices of views. `masks`: one 512×512 black/white PNG per selected view, normalised from the painted alpha channel. Empty masks are rejected.
- `settings`: `{strength: subtle|moderate|strong, crossViewConsistency: boolean, model}`.
- `image_grid`: the selected views side by side in one SVG, each as a nested `<svg id='cell-N'>` (ids prefixed to avoid clashes), plus a PNG render. `grid_mask` is the masks tiled the same way. The model also gets a third image: the grid with the mask shown in translucent red.
- `edited_grid`: the full SVG the model returns. `tool_2 decompose` splits it by `cell-N`. If a cell is missing, validation fails and the call is retried.
- `views_2` (tool_2 compose): a **masked composite**. Each edited view equals the original view outside the mask and the edited view inside it, using an SVG `<mask>` built from the mask PNG. This *enforces* "edit only inside the mask" in code instead of relying on the prompt.
- `decision`: `accept | refine`.

## Interaction and triggers
- **Process 1** starts when "Generate views" is clicked. All seven steps then run automatically on the server. The UI polls every 1.5 s and shows each step's status and duration. "Regenerate views" reruns Process 1 and clears the rounds and the 3D object.
- **Process 2:** *select* means clicking view cards (multi-select), and each card shows a score bar. *specify* opens one mask canvas per selected view (brush, eraser, size, clear, mask all), an inpainting prompt **prefilled from the optimised prompts** of the selected views, and the settings controls. The "Inpaint" button is disabled until every selected view has a mask. *evaluate* is a review panel showing the grid, mask and edited grid, a before/after pair for each edited view, and the full `views_2` strip, with **Accept views** and **Refine again** buttons.
- **Loop (`human modify` → start state):** I read the design literally. "Refine again" discards the candidate and goes back to `views_1 + scores_1 + optimized_prompts_1`. The editor reappears with the same prompt and masks so you can change them. Each round always edits `views_1`, not the previous candidate, and earlier rounds stay listed in a "Rounds" table. Accepting a newer round replaces the previously accepted one.
- **Process 3** starts with "Build 3D". It is only available after a round has been accepted, because the design feeds it `views_2`. You cannot go to 3D without editing at least one view; that follows the design.
- **Visible trace:** "prompts & checks" on a card shows the view prompt, the optimised prompt, the meta-prompt, and the question graph as an indented outline with yes/no badges. A "yes" struck through in amber means a parent question failed.

## Layout and styling
- **Setup page:** a drop zone for the image, a description text area, the number of views, and the model.
- **Workspace:** a sticky left column with the inputs and the Process 1 step log. The main column holds, in order: views grid, editor, current round, round history, 3D viewer.
- **Style:** light neutral theme with one blue accent and green/amber/red score colours (≥80% / ≥50% / below). Design identifiers are shown as small code tags (`model_4 modify`, `views₂`) so each part of the UI can be traced back to the design.

## Model prompts (summary; full text in `server/pipeline*.ts`)
- **model_1:** a "multi-view illustrator". It looks at the reference image and draws all N views in **one** call for consistency, with a plain background, the object filling about 70% of the canvas, and no text.
- **model_2:** a "prompt engineer". *extract* writes 1–3 sentences per viewpoint saying what is visible from that side. *decompose* writes 4–12 atomic yes/no questions, with entities as roots. *modify* rewrites each meta-prompt into a 1–4 sentence prompt.
- **model_3:** a strict VQA judge that looks only at the image and answers "yes" only if the image clearly shows the fact.
- **model_4:** an SVG inpainting model. It gets the grid PNG, the mask overlay PNG, the mask bounding boxes, the grid SVG source, the instruction, a sentence for the chosen strength, and an optional sentence asking for consistency across views. It must keep the `cell-N` structure.
- **model_5:** reconstructs the object from primitives. The prompt fixes the conventions: unit primitives, Y up, front facing +Z, each image tied to its azimuth.

## Deviations and limits
- No steps were added. Rasterisation and sanitisation are hidden helpers inside existing tool steps. `tool_2 decompose` (splitting the grid) runs inside model_4's output validation so that a broken grid causes a retry. It is still recorded as its own step.
- Image quality is limited to what an LLM can draw as SVG. With haiku, side views sometimes put the handle on the wrong side, and the VQA judge is noisy. That is the evaluation loop doing its job, but expect lower scores than a diffusion model would get.

## Did the design remind me of a published system?

It did not match any single system I can name with confidence. It is clearly built from well-known parts, and I used my knowledge of them:

- **Question graphs + VQA scoring:** the *Davidsonian Scene Graph* (DSG, Cho et al., ICLR 2024). From it I took the entity/attribute/relation question categories, entities as root nodes, and the rule that a child question fails when its parent fails.
- **Meta-prompt → optimised prompt from a score:** *OPT2I* (Mañas et al., 2024, prompt optimisation for text-to-image consistency). From it I took putting the score and the failed questions into the meta-prompt and asking an LLM to rewrite the prompt.
- **Image grid + grid mask for multi-view inpainting, then lift to 3D:** the grid layout used by multi-view diffusion models such as *Zero123++* and *Instant3D*, where several views are tiled into one image so edits stay consistent, followed by a feed-forward reconstructor (LRM-style). This led me to tile *only the selected views* side by side, to add the cross-view consistency setting, to use turntable azimuths at a fixed elevation, and to treat model_5 as "reconstruction from multiple views".

The following were my own choices and do not come from those systems: the SVG representation, the masked SVG compositing, the primitive-based 3D output, and the whole UI.
