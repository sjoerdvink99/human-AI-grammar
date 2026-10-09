# NOTES: decisions the design did not determine

## Platform and libraries
- **Stack**: Vite + React 19 + TypeScript frontend, and an Express 5 backend run with `tsx`. No state library: plain React state in `App.tsx`.
- **Tests**: Vitest, covering tool_3 (HSV segmentation, dilation, prompt extraction, prompt composition) and the SVG validation and compositing.
- **Rasterizing**: `@resvg/resvg-js` on the server. It turns SVG schemes into PNG for model input and checks that model output renders.
- **Persistence**: none. The session lives in browser memory. Schemes can be downloaded as SVG.

## Models (the largest deviation, forced by the environment)
- No diffusion models are available. All three model roles call the Claude Code CLI through one function, `callModel()` (`server/model.ts`): `claude -p --output-format json --json-schema <schema> --system-prompt <role prompt> --tools Read`, with `CLAUDECODE` removed from the environment and the prompt sent on stdin. Default model `sonnet` (`CLAUDE_MODEL` overrides it). Every call retries once when its output is rejected.
- **Image medium**: generated "images" are **SVG vector concept renderings**. Input images (the photo, masks, rasterized schemes) are written to a temporary directory, and the model reads them with its Read tool.
- **model_1 (image-to-image)**: the prompt tells the model to treat the photo as structural conditioning (silhouette, part positions, viewpoint) and to treat the craft colors as part markers, not final colors. Output: `{svg, description}` with the canvas equal to the photo's pixel size.
- **model_2 (inpainting)**: for each region the model returns a full-canvas SVG with a transparent background. **Code**, not the prompt, clips each SVG to its mask (feathered with a Gaussian blur) and lays it over the base, so the area outside the mask is guaranteed unchanged. Results nest earlier SVGs as `<image>` data URIs, which avoids id collisions.
- **control_weights**: `[0.35, 0.65, 0.9]`. The weight is passed to model_2 as a number plus a verbal strength band (low: refine the existing content, medium: apply the prompt keeping the shape, high: redesign freely). One model_2 call per weight, run in parallel, gives one candidate per weight. Process 2 uses a fixed weight of 0.8. The weights are shown read-only, because the design has no human step that sets them.
- **model_3 (point-based editing)**: the model receives the clean scheme, an annotated copy with numbered anchors and arrows (drawn by code), and the coordinate list. It redraws the whole SVG. Unlike model_2, nothing in code guarantees that unaffected areas stay unchanged; only the prompt asks for it.
- **Validation of generated output**: extract the `<svg>`, strip `<script>`, `<foreignObject>`, event attributes and non-data external hrefs, force width, height and viewBox, and render it once with resvg. Output that fails is rejected and retried.

## Tools
- **tool_1 camera**: `getUserMedia` (rear camera preferred) with a capture button, plus file upload as a fallback. Photos are downscaled to at most 768 px and stored as PNG data URLs.
- **tool_2 voice**: browser Web Speech API (continuous, interim results shown). Final phrases are appended to an editable requirements textarea, so written instructions work too (the description says "spoken or written"). The spoken audio itself is not stored.
- **tool_3 extract**: requirements are split into sentences. A sentence that names a color word becomes a local prompt for that color; sentences that name no color form the global prompt. Fixed color set with HSV hue ranges: red, orange, yellow, green, blue (also cyan and teal), purple, pink. Pixels count only at saturation ≥ 0.35 and value ≥ 0.25. A color covering less than 0.2 % of the image is treated as absent: its sentence moves into the global prompt and a warning is shown. Dilation uses a square element with radius 1.5 % of the longer side. Segmentation runs in the browser (canvas pixels).
- **tool_3 compose**: styled prompt = global prompt + ". " + the style preset's descriptive suffix.
- **Style presets** (my choice): No preset, Minimalist, Futuristic, Retro, Organic, Industrial, Playful.
- **Materials list** (my choice): clay, foam board/card, building bricks, colored paper/tape, pipe cleaners/straws, plus the recognized color swatches.

## Interaction and layout
- Two top-level tabs: **Generate schemes** (process 1) and **Refine scheme** (processes 2–4, enabled once a scheme is chosen).
- Process 1: the left sidebar is a numbered checklist (build → photograph → describe → style → "Generate design schemes"). The main area shows the pipeline's intermediate outputs: photo with toggleable colored mask overlays, the prepared prompts, the weight bars, the initial scheme, then a candidate gallery (click to pick, then "Use this scheme →"). Once the style is chosen, tool_3, model_1 and model_2 run as one chain started by the Generate button, because the design has no human step between them. "↻ New candidates" reruns only model_2, and "↻ Generate again" reruns the whole chain.
- While a step runs, the header shows a spinner with the active actor and elapsed seconds. No streaming. Errors appear in a dismissible banner.
- Process 2: brush on an overlay canvas (adjustable size, clear button), then a text field, then "Regenerate region".
- Process 3: click to place an anchor, drag to set its arrow, drag an arrow head to adjust it. A list shows the coordinates with remove buttons.
- Results of processes 2 and 3 appear next to the scheme for review, with **Keep as current scheme / Try again / Discard**.
- **Extension beyond the design (flagged)**: "Keep as current scheme" makes a regenerated or adjusted scheme the new `scheme`, so further edits chain. A version strip keeps every scheme version, and clicking one makes it current (revert). The design has every edit start from `scheme_1`; without this, each edit would have to restart from the original pick.
- Process 4: the "Iterate prototype" mode shows the scheme next to the photo of the prototype it came from, with an optional note field ("what did you change?") standing in for the physical `[human modify]`. Taking a new photo creates round N+1 (`physical_model_N`, `captured_image_N`), carries over requirements and style, and switches back to Generate, where the designer starts the next generation. Earlier rounds stay available through round buttons.
- Visual style: warm neutral background, dark header, orange accent, magenta for brush and anchor marks (chosen to contrast with the part colors).

## Verification performed
- `npm run typecheck`, `npm test` (9 passing), and `npm run build` succeed.
- `scripts/smoke.ts` ran model_1 → model_2 (two masked regions) → model_3 against the real CLI. Each call took 8–13 s, and the outputs were checked visually.
- The UI was server-rendered once to check that it mounts. It was **not** driven in a real browser; camera, microphone, brush and drag interactions are untested beyond type checking.

## Did the design remind me of a published system?
Yes, in part. The combination of a tangible craft-material prototype with color-coded parts, HSV color segmentation into per-part masks, an image-to-image pass followed by inpainting of the colored regions, and point-based "drag" editing resembles research prototypes from the CHI/UIST community on tangible or physical-prototype-driven generative design for industrial designers. I cannot name a specific paper with confidence. The drag-style anchor-and-arrow editing that model_3 describes is clearly in the spirit of **DragGAN / DragDiffusion** (point-based image manipulation), and the per-region masked prompts recall regional or inpainting pipelines built on Stable Diffusion with ControlNet ("control weights" read like ControlNet conditioning scales).

Choices that came from that background knowledge rather than from the design:
- Reading `control_weights` as conditioning strengths that run from "preserve" to "reinterpret", with one candidate per weight (ControlNet-scale intuition).
- The model_3 interaction: click an anchor, drag to a target, numbered arrows, and an annotated image for the model (DragGAN-style UI).
- Feathering the mask edges when compositing inpainted regions (standard inpainting practice).
- Telling model_1 that craft colors mark parts rather than final colors.
Everything else, including the SVG substitution, the color set and thresholds, the prompt wording, and the layout, is my own default.
