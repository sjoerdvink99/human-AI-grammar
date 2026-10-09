# NOTES — decisions the design did not determine

The design gives three processes as grammar expressions only. It has no goal, no system or process
descriptions, no representation descriptions, no references and no images. Everything below was my choice.

## Interpreting the design

- **Domain.** I read the identifiers (`room_image`, `segmentation_map`, `depth_map`, `designs`) as an
  interior-redesign tool: photo of a room → redesigned versions of the same room.
- **Process connections.** Process 1 runs automatically when a photo is uploaded. Process 2 is the first
  "Generate designs" click. Process 3 is every later round: like/bookmark → preferred prompts → edit brief
  → "Generate round N". It loops for as long as the user keeps clicking. Nothing ends the loop automatically.
- **room_image drops out of the state.** In process 2, `room_image_1` is in the context of `model_3 expand`
  but not of `tool compose` or `model_4 generate`. In process 3 it is not there at all. I followed this
  literally: round 1's expand call gets the photo, later rounds get only a text summary of the segmentation
  and depth. Generation never sees the photo, only segmentation + depth (as in a ControlNet-style setup).
- **Order of the extractions.** I run segmentation and then depth one after the other, as the expression
  orders them. The depth prompt does not use the segmentation, because they are independent model roles.
- **liked_bookmarked (selection record).** `{designId: {liked, bookmarked}}`. Liking and bookmarking
  both add the design's image prompt to `preferred_prompts`. Bookmarks also go in a "Bookmarks" strip.
  Unliking removes the prompt. `preferred_prompts` is derived from the selection by `expandPreferredPrompts`
  across all rounds; the user cannot edit it directly, because the design has no human step on it.
- **human modify.** Covers only `requirements` and `controls` (the two that get version `_2`).
- **Loop closing to `_1` versions.** The last step of process 3 ends in the `_1` state. I treat versions as
  rounds: each round stores a snapshot of requirements, controls, preferred prompts, directions, prompts and
  designs, and every earlier round stays visible in the gallery.
- **`new_directions` not shown separately.** Each direction is shown as the caption of its design card.
  The composed prompt is in a "prompt" disclosure.

## Representations (contents I chose)

- `segmentation_map`: 1–40 regions `{label, category ∈ structure|opening|furniture|decor|fixture, polygon in 0..1}`, validated with zod.
- `depth_map`: a 12×16 grid of relative depth 0 (near)…1 (far) plus a vanishing point, validated with zod.
  It is shown as a blurred heat map (warm = near, blue = far) over the photo.
- `controls`: room type, style (10 presets), palette, mood, budget (Low/Medium/High), structure fidelity (0–1),
  novelty (0–1), designs per round (1–6; default 4).
- `requirements`: free text.
- `image_prompts`: deterministic template (style + room type + direction + palette + mood + budget +
  requirements + a "keep what the user liked" note + a structure phrase picked from structure fidelity).
- `designs`: SVG strings.

## Models and prompts

- Provider: local Claude Code CLI (`claude -p --output-format json --model sonnet`, `CLAUDECODE` removed),
  behind `callModel()` in `server/model.ts`. Images are passed as file paths that the model reads with the
  `Read` tool (only that tool is allowed). Text-only calls have the tools turned off.
- Each model role (model_1…model_4) has its own prompt in `server/steps.ts`.
  - model_1: "semantic segmentation model for interior photos", returns JSON polygons.
  - model_2: "monocular depth estimation model", returns a JSON grid.
  - model_3: an interior design assistant that returns N directions as JSON. A novelty slider sets whether the
    directions refine or explore relative to the preferred prompts. Earlier directions are passed in so they
    are not repeated.
  - model_4: **image generation is replaced by SVG generation**, because no image model or API key is available.
    The model gets the segmentation polygons in canvas pixels, the per-region depth and the vanishing point, and
    is told to keep the structure polygons and redraw the furniture. Swap `generateDesignImage()` for a real
    depth/segmentation-conditioned diffusion model.
- Validation: JSON outputs go through zod with one retry that includes the validation error. SVG output is
  extracted and sanitised (scripts, event handlers, foreignObject and external hrefs are removed), then shown via
  `<img src="data:…">`.
- Generative handling (`~`): loading spinners per step, one call per design run in parallel so the cards fill in
  as they finish, a per-card Regenerate (↻) button, and error states with retry.

## Stack, layout, styling

- Node 20 + Express + TypeScript (tsx) backend; Vite + React 18 + TypeScript frontend; plain CSS; zod.
- Layout: top bar with a 3-step indicator (Room → Brief & generate → Like, refine, repeat) and "Export session".
  A sticky left sidebar holds the Room panel (Photo / Segmentation / Depth tabs, hover-linked legend chips) and
  the Brief panel. The main area holds the gallery of rounds (newest first, grid of cards), a bookmark strip, and a
  zoom modal with like/bookmark.
- Styling: warm neutral palette, green accent, coral for like, gold for bookmark.
- Persistence: the uploaded photo is saved in `data/uploads/` (resized client-side to ≤1024 px JPEG). Session state
  lives in the browser, and "Export session" downloads it as JSON. Nothing is saved across reloads.

## Verification

- `npm run typecheck`, `npm test` (4 tests) and `npm run build` pass.
- I called every model endpoint against the real CLI with a synthetic room image: segmentation (~7 s),
  depth (~12 s), directions (~13 s), generation (~23 s per design). Example output: `docs/sample-design.png`.
- I did not click through the UI in a browser. The production build is served and the API returns proper errors.

## Did this remind me of a published system?

Yes. The structure (room photo → segmentation + depth → prompt expansion → conditioned image generation →
like/bookmark → preferences → next round) reminded me of the HCI work on **generative-AI interior design
ideation**. In particular it resembled systems that use ControlNet-style conditioning on segmentation and depth to
keep a room's layout while an LLM expands user requirements into prompts. I could not name one specific paper with
confidence; it may be one of several CHI/DIS-era interior-design ideation tools. Choices that came from this general
knowledge rather than from the design:

- Treating `segmentation_map` + `depth_map` as **conditioning for the image generator** (ControlNet-style), which is
  why generation gets polygons and depth but not the photo, and why there is a "Keep room structure" slider.
- Using an LLM for `model_3 expand` to turn short requirements into several richer, varied prompts.
- The controls fields (style presets, palette, mood, budget, room type) are common interior-design parameters, not
  taken from the design.
- Interpreting liked/bookmarked designs as a preference signal fed back into prompt expansion.

The SVG substitute for image generation, the category set, the depth grid format, the layout and all prompts are my
own choices for this environment.
