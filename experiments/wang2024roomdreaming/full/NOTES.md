# NOTES — decisions the design did not determine

## Models (the biggest departure)
The only model available was the local Claude Code CLI (no API key, no vision, depth, or diffusion services). Every model step therefore goes through `callModel()` in `server/model.js`, which spawns `claude -p --output-format json --system-prompt …` with `CLAUDECODE` removed from the environment. Each model role has its own system prompt. Vision steps grant only the `Read` tool, and `--add-dir` gives it the project's data directory. Text steps run with `--tools ""`.
- **model_1 (semantic segmentation):** Claude views the photo and returns labeled polygons. This is coarse (4–12 points per region), not a pixel-accurate mask. The labels come from a fixed set of 19 (wall, floor, ceiling, window, door, cabinet, bed, sofa, chair, table, shelf, lamp, rug, curtain, plant, artwork, fireplace, appliance, other). Unknown labels are mapped onto this set or become `other`.
- **model_2 (monocular depth):** Claude views the photo plus the segmentation polygons and returns a 12×16 grid of relative depth (0 = near, 1 = far). The validator resamples any other grid size to 12×16. Passing the segmentation to the depth step follows the expression, whose state before model_2 contains it.
- **model_3 (language model):** returns `{"directions":[…]}`. Each direction is one phrase of 8–20 words naming a style, palette, materials, and a signature piece. It receives the room-element labels, the depth range, the requirements, the adherence value, and the preferred directions it should *not* repeat. In process 2 it also receives the room photo, because `room_image_1` is in that state; in process 3 it does not, because the photo is absent from that state.
- **model_4 (diffusion with depth and segmentation conditioning):** Claude writes an 800-px-wide SVG. The segmentation polygons are converted to canvas pixels and given as layout to follow, and the depth grid is given for perspective and shading. At adherence ≥ 0.5 all polygons are passed; below that, only structural ones (wall, floor, ceiling, window, door, fireplace). The output is **illustrative, not photorealistic**. Swapping `generateDesign()` / `callModel()` for a real ControlNet-style diffusion service is the intended upgrade.
- **Validation of generative output:** JSON is extracted from the text, including fenced blocks. Coordinates and depths are clamped to 0..1, and directions are de-duplicated. SVGs are sanitized (scripts, `foreignObject`, event handlers, and external hrefs are removed) and rejected if they lack a `viewBox` or have fewer than 8 shapes. Each model step is tried at most twice.
- No `--model` is set by default. `CLAUDE_MODEL` or `MODEL_MODEL_n` can override it.

## Data formats
- `controls`: `{adherence 0..1 (default 0.7), newRatio 0..1 (default 1.0, switching automatically to 0.5 once preferences exist unless the user has moved the slider), batchSize 1..8 (default 4)}`. The design names adherence and the share of new directions; batch size is my addition, folded into the same record.
- `liked_bookmarked`: `{designId: {liked, bookmarked}}`. Likes and bookmarks are independent toggles.
- `preferred_prompts`: `[{designId, prompt, direction, weight}]`, with weight 1 for a like, 2 for a bookmark, and 3 for both. Un-liking removes the entry. A version counter is shown in the UI and recorded on each round.
- `image_prompts` (tool compose): `"<direction>; <requirements>; photorealistic interior photograph, <adherence phrase>"`. The adherence value maps to one of four phrases. With `n` = batch size, `round(n·newRatio)` prompts come from new directions and the rest come from weighted sampling of preferred directions, without replacement until the pool is exhausted. Before any preference exists, every prompt uses a new direction.
- `requirements` and `controls` are versioned arrays. A new version is pushed only when the value changed. Each round records the versions it used.

## Architecture and libraries
- Node 20 and Express 5 are the only runtime dependency. The frontend is vanilla JS, HTML, and CSS with no build step. Tests use `node:test`. There is no TypeScript compiler: the files are `// @ts-check` JS, and `npm run check` is a syntax check.
- State is kept in memory per project. Files go under `data/<projectId>/` (photo and SVGs) and are lost from memory on restart. Uploads are downscaled in the browser to at most 1280 px and re-encoded as JPEG.
- Long model calls run asynchronously. The client polls `GET /api/projects/:id` every 1.5 s while anything is pending; there is no streaming.
- Process triggers: process 1 runs automatically on upload, with a Retry button if it fails. Process 2 runs from the **Generate designs** button. Process 3's loop runs from **Generate more**, and only one batch can run at a time. `tool expand` runs immediately on each like or bookmark click.

## Layout and interaction
- The layout has three columns. **Room** shows the photo with Photo / Segmentation / Depth toggles, a colored polygon overlay with labels and a legend, and a depth heat map (warm = near, blue = far, upscaled smoothly). **Requirements & controls** holds a textarea, sliders, a ratio hint ("Next batch: 2 new directions, 2 variations…"), the Generate button, the list of preferred prompts with their weights, and a bookmark thumbnail strip. **Design alternatives** shows the rounds, newest first.
- Each round shows its number, the versions of requirements, controls, and preferred prompts it used, the requirements text, and the new-direction chips from model_3. Then comes a card grid. Each card has a badge ("new direction" / "variation of favourite"), an expandable full prompt, ♥ like, ★ bookmark, and ⟳ Regenerate (same prompt, new sample). A card is outlined once it is liked or bookmarked. Clicking an image opens a lightbox.
- Loading states: spinners for the analysis steps, the current round step, and each card ("rendering…"). Failed cards show the error and can be regenerated.
- Collaboration between homeowners and designers is mentioned only in the goal; no process covers it. My only support for it is a shareable `?project=<id>` link that opens the same session. There are no accounts, roles, or comments.
- The visual style is a warm neutral palette with a terracotta accent and system fonts.

## Verification performed
- 8 unit tests pass (`npm test`).
- I ran an end-to-end API walkthrough with a synthetic room photo. Process 1 produced 6 regions and a depth grid. Round 1 (process 2) produced 3 directions and 3 SVG designs. After a like and a bookmark, rounds 2 and 3 (process 3) mixed 2 new directions with 2 preferred variations.
- In headless Chromium, I uploaded a photo through the UI, toggled the layers, and toggled a like. There were no page errors.
- Timing: segmentation took about 8 s, depth about 12 s, directions about 6 s, and each SVG design about 60 s (the designs in a batch render in parallel).

## Did the design remind me of a published system?
Only in general terms. I cannot name a specific published system with confidence. The design reads like a recent HCI research prototype (CHI/UIST era, 2024–2025) for generative interior design ideation that supports homeowners and designers. It also resembles the publicly known pipeline of ControlNet-based "redesign your room from a photo" tools, which condition Stable Diffusion on segmentation and depth maps. The specific mechanism of a "New Design Directions" ratio that mixes LLM-proposed directions with resampled prompts from liked or bookmarked images is not something I can attribute to a paper I remember. I did not look anything up.

Choices that came from general knowledge rather than from the design:
- The *assumption* that model_4 is a ControlNet-style diffusion model. The design only says "diffusion … with depth and segmentation conditioning", and this assumption only shaped how I phrased the conditioning in the SVG prompt.
- The fixed segmentation label set uses ADE20K-like indoor categories (wall, floor, ceiling, window, door, cabinet, bed, …), which come from my familiarity with common segmentation datasets.
- The defaults of a 4-image batch and an adherence slider described as "keep layout ↔ loose inspiration" reflect how such tools usually present ControlNet conditioning strength.

Everything else (weights for likes and bookmarks, the compose format, the ratio semantics, the layout, versioning, the Regenerate button, and the share link) is my own choice, made to fit the design's expressions.
