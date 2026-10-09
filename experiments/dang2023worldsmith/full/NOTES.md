# NOTES — decisions the design did not determine

## Model and provider
- **Image model.** The design specifies a diffusion model, but only the Claude Code CLI is available. Every model
  step asks Claude to "paint" an **SVG** illustration instead: tiles are 512×512 and the world is 1600×900. All
  `visual` representations are SVG strings. This is the biggest departure from the design. The images are vector
  illustrations, not photographic diffusion output.
- **Provider.** `callModel()` in `server/model.ts` spawns `claude -p --output-format json --model sonnet --tools ""
  --no-session-persistence --system-prompt …` with `CLAUDECODE` removed and the prompt sent on stdin. The model can
  be changed with `HAI_MODEL`. The timeout is 240 s.
- **Candidates.** There are 3 candidates per request by default (adjustable 1–4 in the header). Each candidate is a
  separate parallel CLI call with a "candidate k of n" variation hint, so candidates differ and appear one by one as
  they finish. The world blend produces one image per round.
- **One model, one prompt per operation.** The design names a single `model` (no `model_1`/`model_2`), so there is
  one system prompt for whole images and one for inpainting fragments. There are eight operation prompts
  (`server/prompts.ts`): generate-tile, generate-from-sketch, modify-with-sketch, modify-regions, modify-branch,
  generate-asset, blend-asset and compose-world.
- **How the model receives sketches and masks.** Sketches are vector strokes serialised as SVG paths. Masks are
  given as a bounding box plus a list of rectangles. The model does not see pixels. For P3, P6 and P8 it reads the
  current tile's SVG source, truncated at 30 KB. In the world prompt each tile's SVG is cut to a 3.5 KB excerpt.
- **Validating outputs.** The app takes the first `<svg>…</svg>` or `<g>` from the model's reply and removes
  `<script>`, `<foreignObject>`, `on*` handlers and external `href` and `url()` references. It then normalises the
  root's size and viewBox and checks that the XML is well formed (`fast-xml-parser`). If the output is invalid,
  the call is retried once before an error is shown on the candidate card.
- **Inpainting is enforced in code, not only in the prompt.** For P4 (regions) and P8 (asset border), the model
  returns only new content. A tool step then composites it over the original through a feathered SVG `<mask>` built
  from the binary mask, so nothing outside the painted area can change. P9/P10 work the other way round: the model
  paints the whole canvas, and the tiles are laid on top with feathered edges. The model's content therefore shows
  only in the blend mask and in a narrow transition band at the tile edges.
- **Nested composition.** When composites are built, documents are nested as inline `<svg>` elements with prefixed
  ids rather than base64 images, so later model steps can still read the markup.

## Data formats
- **Strokes:** `{points, width, color}` in image coordinates.
- **Masks:** `{width, height, cell, rects[]}`. Strokes are rasterised on an 8 px grid for tiles and the blend mask
  uses a 20 px grid for the world. Filled cells are merged into rectangles (row runs, then vertical merges).
- **History:** a parent-linked list of nodes `{inputs, candidates, chosenId}`, one tree per tile. The asset library
  is shared across tiles.
- **"Changed inputs" (P5).** If a request's inputs equal the selected node's inputs, the new candidates are added to
  that node ("↻ More like this"). Otherwise a new child of the selected node is created.
- **World rounds** store a snapshot of the layout, the prompt, the tile images and the mask, so earlier world images
  can be compared and their layouts restored (P10).
- **Persistence:** the whole project is stored as JSON in `data/project.json` through `GET/PUT /api/project`, with a
  600 ms debounced autosave. Candidates still generating when the page reloads are marked "interrupted".

## Layout, styling, interaction
- **Layout:** three columns. The left column holds the tiles list and asset library, the centre holds the tile
  editor with mode tabs and the candidate gallery, and the right holds the generation history tree. A header tab
  switches to the World canvas.
- **Editor modes:** Text, Sketch, Paint regions, Blend asset and New asset. The sketch prompt (P2) and the scene
  prompt are the same per-tile text field; the label changes in sketch-from-blank mode.
- **Sketch mode:** a checkbox "Draw over the current tile" switches between P3 (refine) and P2 (blank canvas). There
  are 8 colour swatches, a brush-size slider, Undo and Clear.
- **Regions:** one colour per region, and clicking a row makes it the active brush. A "Show binary masks" toggle
  displays the tool-translate output.
- **History tree:** a horizontal node-link layout with thumbnails. Badges show the generation kind, asset nodes have
  dashed borders and a green dot marks a node where a candidate was chosen. Clicking a node restores it. The P6
  "Generate alternatives" button only appears after a node is restored, and stays disabled until the description
  changes.
- **New asset branch:** "+ Asset branch" in the tree header branches from the selected node. It is also available
  when there is no history yet.
- **Asset blending:** assets are dragged with HTML5 drag-and-drop from the library onto the stage at 180 px. The
  asset can be moved and resized with its aspect ratio locked. A "Paint border" brush is pink.
- **World canvas:** each tile is added with a checkbox. Tiles are placed on a default grid at 360 px; you drag the
  body to move a tile and the corner handle to resize it freely. Tile images fill their rectangle with "slice"
  cropping. The blend mask can be overlaid and its empty-space percentage is shown. A rounds strip shows the history
  of world images, and each round can be downloaded as SVG.
- **Styling:** a light, neutral palette with one blue accent, system font and plain CSS (`src/styles.css`).

## Libraries
React 19 + Vite + TypeScript, Zustand (state), Express + tsx (server), fast-xml-parser (validating SVG output),
Vitest (tests) and concurrently (dev).

## Verification status
- Typecheck, production build and 10 unit tests pass.
- `npm run smoke` ran every model operation against the real CLI. All outputs were valid SVG, and each call took
  10–35 s. Rendered checks of the region inpainting, the asset blend and the world blend looked correct.
- I could not click through the UI itself, because no browser was available in this environment. The UI compiles
  and its endpoints were exercised through the same request-building code (`src/requests.ts`).

## Did the design remind me of a published system?
Yes. Its combination of tiles generated from text, sketches and painted regions, a generation-history tree with
branching, reusable assets dragged onto tiles, and blending tiles into one large "world" image closely matches
**WorldSmith** (Dang et al., UIST 2023), a multimodal image-generation tool for prototyping fictional worlds. It
also resembles tree-structured prompt-history interfaces in general.

Choices that came from that knowledge rather than from the design:
- Calling the history panel the "Tree View" with thumbnails, and treating "+ Asset branch" as starting a sub-branch
  with a cleared canvas. The design's P6/P7 descriptions say this too, but my picture of the layout came from
  memory of that system.
- The tile-on-global-canvas metaphor, with the model filling the empty space between tiles. This *is* in the design;
  feathered tile edges over the model's fill is my own technique, chosen to imitate inpainting-based outpainting.
- The fantasy/world-map flavour of the style prompt and of the placeholder examples (village, volcano, wizard tower).
- Nothing else. The mask format, the SVG substitution for diffusion, the history dedupe rule, the layout and the
  prompts are my own decisions.
