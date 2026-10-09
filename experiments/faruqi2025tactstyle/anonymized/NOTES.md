# NOTES — decisions the design did not determine

The design gave only typed expressions. It has no goal, no descriptions (system, process or representation), no references and no images, and identifiers are opaque (`r1`…`r22`). So almost every semantic decision below is mine.

## Domain interpretation
- **Overall domain:** sketch-guided terrain (heightmap) authoring, ending in a 3D-printable model. I chose it because it gives the many `spatial` artifacts a single meaning (elevation grids, regions and meshes). It also explains `train` on code plus two image collections (paired sketches and terrains), and it gives `translate → execute` ending in `spatial` a meaning: render, then build a solid mesh.
- **r1 (artifact formal):** a JSON training spec listing the style parameters to learn (name, min, max, description). It is edited in a highlighted code editor.
- **r2\* / r3\*:** example terrains (grayscale PNG, white = high) and example sketches (grey background; white ridge, black valley, blue river, orange peak), paired by index.
- **r4 (numeric):** a style-weight vector, one value per r1 parameter, shown as bars.
- **r5:** the base terrain, 128×128, either procedural fBm noise (with a seed) or an uploaded grayscale image.
- **r6:** min-max normalised and resampled to 64×64.
- **r7:** upsampled to 128×128 with seeded fine detail. This is my reading of `expand`.
- **r8 / r17 (instruction visual):** a stroke sketch over the terrain relief. It is stored as strokes and rendered as an image.
- **r9 / r18 (instruction numeric):** strength, height scale, detail and seed.
- **r10 / r19:** the conditioning sent to the model, made of a 16×16 coarse elevation grid (digits 0–9) and the sketch strokes, shown as a relief-plus-strokes preview. r19 is the selected region plus an 8 px context margin.
- **r11 / r20 (artifact visual):** an SVG grayscale heightmap written by the model, then rasterised in the browser and read back as luminance.
- **r12:** the normalised r5 blended with r11 by `strength`, then scaled by `heightScale`. This uses r9, which is still in that state.
- **r13 / r21:** a hillshaded, hypsometric-tinted render. r21 adds region outlines and IDs, because r15 is in the state.
- **r14 / r22:** a closed solid mesh (top surface, skirt and base; 100 mm footprint) shown in three.js with the render draped on it, with STL download. This is my reading of `execute`.
- **r15\*:** a fixed 4×4 tile grid. I chose a grid over segmentation for simplicity.
- **r16:** the clicked tile.

## Flow and triggers (no process descriptions given)
- **Layout:** four tabs, one per process. Each panel is labelled with its identifier, and each transformation with its `[actor op]` label.
- **Process 1:** runs on a "Train" button. A "Load sample dataset" button creates 4 synthetic sketch/terrain pairs. Each pair is generated from the same random strokes, so the sketch really produced the terrain.
- **Process 2:**
  - Choosing r5 runs tool_1 and then tool_2 automatically.
  - r10 is recomputed live as the user sketches.
  - "Generate" calls the model, then runs blend, render and mesh automatically. There is no human review between r11 and r12, because the design has a tool act next. "Regenerate" repeats the call.
  - Process 2's r12 and r14 do **not** feed back into r7. The design keeps r7 separate, so Refine and Export work on r7, not on r12.
- **Process 3:**
  - Decompose runs automatically when r7 exists.
  - The user clicks a tile (select), sketches on a zoomed crop that includes the margin, and sets controls.
  - "Generate region" calls the model, and the patch is pasted back with a feathered mask and border-level matching. This closes the loop.
  - Selection and sketch are cleared after each round, because the loop returns to `r7 + r15* + r4`.
  - Earlier r7 rounds are kept, with Undo and click-to-revert. Choosing a new r5 also pushes the old r7 into this history.
- **Process 4:** a "Render & build" button, plus a relief (mm) slider for the mesh.
- **State:** everything is in memory. Nothing persists across reloads except files the user downloads.

## Model calls
- **Single provider function:** `callModel()` in `server/model.ts` spawns `claude -p --output-format json --model sonnet`, with `CLAUDECODE` removed and the prompt sent on stdin. Calls without images disallow all tools and run in an empty temp directory.
- **Train:**
  - PNGs are written to a temp directory, and the model is allowed only `Read` on that directory.
  - Because a CLI LLM cannot do gradient training, "train" here is in-context fitting: the model inspects the pairs and returns `{weights, rationale}`.
  - The server checks every spec parameter is present and numeric, and clamps values to [min, max] with warnings.
- **Generate:**
  - One prompt is shared by the global and region modes, with mode-specific wording.
  - It asks for grayscale SVG only, using gradients, blur and feTurbulence, under 12 KB.
  - The server pulls out the `<svg>`, rejects scripts, `foreignObject`, event handlers, `<image>` and external hrefs, and forces 256×256.
  - It retries once, telling the model why the previous output was rejected.
- **Stroke handling:** strokes are thinned to 12 points each. The sketch reaches the model as stroke coordinates, not as an image. That is faster and more precise, and it is the same information as the visual sketch.

## Libraries and styling
- **Libraries:** Vite, React 19 and TypeScript; Express with tsx; three.js (OrbitControls) for the 3D view; Vitest for tests. I did not add a state library (plain React state at the App level) or a syntax-highlighting library (a small regex JSON highlighter sits under a transparent textarea).
- **Styling:** a dark theme with hand-written CSS. Colour shows the actor: model is purple, tool blue, human orange.

## Verification
- `tsc --noEmit` and `vite build` pass, and 12 Vitest tests pass.
- Both API endpoints were exercised against the real CLI, taking about 10–16 s per call.
- A headless-Chromium walkthrough reached every transformation in all four processes (train, global generate, one refine round, export) with no runtime errors. The only console message was a 404 for a missing favicon.

## Did the design remind me of a published system?
Yes, loosely. With no names or descriptions, the structure suggested **example-based or sketch-based terrain authoring with a learned generator**. The closest I know is Guérin et al., *Interactive Example-Based Terrain Authoring with Conditional Generative Adversarial Networks* (SIGGRAPH Asia 2017). There, a cGAN is trained on pairs of user sketches (ridges, rivers, peaks) and real terrains, and users sketch globally and then edit locally. Later sketch-to-terrain and terrain-inpainting work follows the same pattern. The final translate/execute into a solid also made me think of terrain-to-3D-print pipelines in general, though no specific paper.

Choices that came from that prior knowledge rather than from the design:
- reading the domain as terrain at all;
- the sketch vocabulary (ridge, valley, river, peak, with colour conventions);
- reading `train` on two image collections as **paired** sketch→terrain training;
- reading process 3 as local region editing or inpainting with a context margin and seam blending.

The 3D-printable mesh, the SVG-as-heightmap trick, the 4×4 region grid and the style-weight vector are my own choices, made to fit the type signatures and the CLI-only model constraint. They do not come from that paper. The paper uses a neural network that outputs heightmaps directly, and its weights are real network parameters, not an interpretable style vector.
