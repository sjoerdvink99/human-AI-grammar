# NOTES — decisions the design did not determine

The design (`design.json`) has four process expressions and nothing else. It has no goal, no
system or process descriptions, no representation descriptions, no references and no images. The
identifiers (`r1`…`r20`) are opaque. Everything below was chosen by me.

## Overall interpretation
- **Domain.** I read the design as a *layout-to-image scene composer*. Spatial pieces get composed into
  a layout, the layout is rendered to a preview, the user gives a spoken description and a style,
  and the system extracts global and per-region prompts. One model generates an image, a second
  model makes variants, and the user picks one. Then come region editing, point-drag editing and
  layout editing. The subject matter (outdoor scenes: sky, tree, house…) is my choice.
- **Meaning of each identifier** (none were given):
  - r1* = palette of object templates
  - r2 = layout of labelled boxes
  - r3 = rendered layout preview
  - r4 = voice clip; r5 = transcript
  - r6 = style
  - r7 = global prompt; r8* = per-object prompts; r9* = per-object bounding boxes
  - r10 = final composed prompt; r11 = numeric parameters (seed, layout adherence, detail, variant count, canvas size)
  - r12 = base image; r13* = variants; r14 = chosen image
  - r15 = rectangle selection; r16 = edit instruction; r17 = region-edited image
  - r18* = handle points; r19* = target points; r20 = drag-edited image
  - r2_2 / r3_2 = edited layout and its re-rendered preview
- **Visual medium → SVG.** Only the Claude CLI is available and it cannot paint pixels, so every
  model-produced `visual` artifact is an SVG document that Claude writes. The tool-rendered layout
  preview (r3) is also SVG.

## Model steps and prompts
- One provider function: `callModel()` in `server/model.ts`. It spawns `claude -p --output-format json --tools ""`
  with `--system-prompt`, sends the prompt on stdin, removes `CLAUDECODE` from the environment, has a 240 s timeout,
  and takes an optional model from `CLAUDE_MODEL`.
- Distinct model roles have distinct system prompts (`server/operations.ts`):
  - model_1 is a "layout-conditioned illustration generator". It gets the final prompt, each object
    prompt with its box, and the numeric params.
  - model_2 is an "SVG image modifier". The same configuration is used for variants (P1) and region edits (P2),
    because the design names the same actor in both.
  - model_3 is a "point-based drag editor". It gets the list of handle → target drags.
- Variants: one model_2 call per variant, run in parallel. Default count is 3 (cap 4), and each
  call gets a fixed "direction": refine, new palette/lighting, expressive, or bold/simplified. If
  some calls fail, the ones that succeeded are still returned.
- The region edit prompt tells the model to change only the inside of the rectangle.
- Output validation (`server/svg.ts`):
  - pulls out the `<svg>…</svg>` block
  - strips `<script>`, `<foreignObject>`, `on*` handlers, `javascript:` hrefs and external image/use references
  - forces the xmlns, viewBox, width and height
  - rejects output that is missing or empty
- Images are shown through `<img src="data:image/svg+xml…">`, so scripts could not run even if any got through.

## Deterministic tool steps
- tool_1 (`renderLayout`) draws translucent coloured boxes with centred labels.
- tool_2 is the browser Web Speech API, run while MediaRecorder records the clip. If the API is
  missing or fails, the transcript becomes a typed text field. Otherwise the transcript is read-only,
  because the design has no human step that edits r5.
- tool_3 extract (`extractPrompts`):
  - removes filler words and splits the transcript into phrases at `.,;` and "and"
  - gives each object the phrases that mention its label or kind, plus a coarse position ("bottom left")
  - uses the remaining phrases plus the style as the global prompt
  - takes the regions straight from the boxes
- tool_3 compose (`composePrompt`):
  - final prompt = scene line + an object list with boxes
  - layout adherence and detail come from a per-style table
  - the seed is an FNV hash of the final prompt, so the same composition always gives the same r11
- Extract and compose run automatically (memoised) as soon as there is a transcript and a style. Their output
  appears in a "Prompt breakdown" panel. The model chain starts only when the user clicks **Generate**.
  model_1 runs first, then model_2 runs automatically.

## Interaction and layout
- Stack: Vite 5 + React 18 + TypeScript frontend, Express + tsx backend. There is no database and
  all state lives in React memory. Vite 5 was chosen because the local Node is 20.17.
- Four tabs: **1 Compose & generate**, **2 Region edit**, **3 Drag edit**, **4 Layout edit**. Tabs 2–4
  unlock once an image (r14) is chosen.
- Tab 1 has three columns:
  - layout canvas with palette
  - layout preview, voice, style, prompt breakdown and Generate
  - results: the base image, then a gallery of variants to pick from
- Layout canvas:
  - add an item by clicking it or dragging it from the palette
  - drag to move; resize from the corner handle
  - selected box: change its label, bring to front, send to back, delete
  - canvas is 640×480
- The base image r12 is shown only until the variants arrive. Only variants can be chosen, because in the
  design r14 is selected from r13*.
- Region edit: drag a rectangle on the image (the area outside it is dimmed), type an instruction,
  then click "Apply to region" or press Enter.
- Drag edit is two explicit steps, matching select then specify:
  1. Click to place numbered red handles.
  2. Click "Next", then drag a blue target marker away from each handle. An arrow shows each move.
- Region and drag edits always start from the chosen image r14, as the design says. Results pile up
  in a list, newest first, so they can be compared. I did **not** add "use this result as the new
  image", because no step in the design does that.
- Layout edit tab:
  - the same layout canvas beside r14
  - the updated preview r3_2
  - the layout as it was when r14 was chosen (r2_1), with a "Revert" button, because the design
    versions r2
  - to regenerate from the new layout, the user goes back to tab 1. That re-enters process 1 and
    adds no new step.
- "Generate again" reruns model_1 + model_2 and replaces the previous round. Earlier rounds are not kept.
- Styles (r6): flat vector, watercolor, pixel art, line drawing, night scene, retro poster.
- Visual style: a neutral light-grey app with white cards and a blue accent.

## Verification done
- `npm run typecheck` passes, as does `npm test` (4 tests covering tool_1, tool_3 extract/compose and SVG sanitising)
  and `npm run build`.
- I called all four model endpoints against the real CLI:
  | Endpoint | Time |
  |---|---|
  | generate | ~19 s |
  | variants (2) | ~38 s |
  | region edit | ~38 s |
  | drag edit | ~34 s |
- I rendered and checked the outputs. The region edit recoloured only the house inside the rectangle,
  and the drag edit moved the tree to its target.
- The UI was not driven in a real browser. Microphone and speech recognition were not exercised.

## Did the design remind me of a published system?
Partly, though not of one specific system for certain. The pipeline is spatial composition →
rendered layout → spoken prompt → style choice → extraction of global prompt + per-region prompts +
regions → layout/region-conditioned diffusion → refinement → selection. It reminded me of research
prototypes that combine **layout- or region-conditioned diffusion** (GLIGEN, MultiDiffusion,
"BoxDiff", region-based prompting) with **multimodal (voice + sketch/layout) image-creation
interfaces**. Process 3, with several spatial selections plus spatial instructions handled by a
separate model, strongly reminded me of **DragGAN / DragDiffusion**-style point-based drag editing.
Process 2 is classic **mask-based inpainting** (as in Stable Diffusion inpainting / Blended Diffusion).
Composing r2 from a collection of spatial pieces also made me think of 3D-blocking tools that render a
scene and then use ControlNet-style conditioning. I could not name one exact paper.

Choices that came from this background knowledge rather than from the design:
- Reading r9* as per-object **bounding boxes** and r8* as **per-region prompts**, and putting the boxes into the
  model_1 prompt, as layout-conditioned generators do.
- Reading r11 as **generation parameters**: seed, a "layout adherence" weight like a ControlNet or
  guidance strength, and a detail level.
- Treating model_2's first use as a **refine/variation** stage (img2img-style), and calling it with a
  rectangle for the region edit (inpainting).
- Building process 3 as **handle points (red) dragged to target points (blue)** with arrows, the
  DragGAN interaction convention, and prompting model_3 to "move the content under the handle to the target".
- Using a palette of boxes as r1*, a common "layout-to-image" input.
