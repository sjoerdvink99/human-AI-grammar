# NOTES — decisions the design did not determine

`design.json` contains ten process expressions. It has no name (only "System X"), no goal, no descriptions, no representation descriptions, no references and no images. Everything below is my own choice.

## Interpretation of the system
- **Purpose.** From the identifiers (tile, scene, sketch, asset, blend, world, layout) I read the system as a tool for building one large "world" image out of square scene tiles. The UI calls the app **Tile World**.
- **How the processes connect.** None was described, so I chose this:
  - Processes 1–4 and 8 live in one **Tile Studio** view and act on the *current tile*.
  - Processes 6–7 live in a **History** view.
  - Processes 9–10 live in a **World** view.
  - A sidebar holds the tile library and the asset library and is shared by all three views.
- **Process 5 trigger** (`tool compose` → history). It runs automatically after every process-1 batch settles. Each text prompt becomes a root prompt node, and its candidates become image children. Each process-1 run adds another root to the same history graph.
- **What history records.** Only processes 1, 6 and 7 write to it, because only those mention history in the design. Results of sketch, region, asset-blend and world steps are not recorded there. They go into the tile's version list or the world version list.
- **Versions.** `tile_image_2/3/4` are new **versions of the current tile**. Each tile keeps all its versions with their source and a note, and a version strip lets you revert or compare. `sketch_tile_1` (process 2) and `alternative_tile_1` (process 6) become **new tiles**.
- **Process 7 inputs.** The history node (`history_node_2`) only decides where the new asset branch attaches. The asset prompt is the only model input, because the node is not in the state just before `[model generate]`.
- **Process 9 starting state** (`tile_image_1 + other_tile_images_1*`). Any tiles from the library can be placed on the layout. The same tile can be placed more than once.
- **Process 10.** Any layout change (move, swap, remove, add) followed by "Recompose world" produces `world_image_2`. The blend prompt is kept as it is. All earlier world images are kept as clickable versions.
- **`world_image` gets no candidate collection.** The design shows none and no human select, so a world is a single model call. It has a loading state and a retry button on error.

## Model and visual medium
- **Images are SVG.** The only model available is the Claude Code CLI and no image generator exists, so every `artifact visual` is an SVG document the model writes. Tiles are 512×512. A world is 512·cols × 512·rows.
- **Provider wrapper.** `callModel({system, prompt})` in `server/model.ts`:
  - runs `claude -p --output-format json --model $MODEL --tools "" --no-session-persistence --system-prompt …`
  - sends the prompt on stdin
  - removes `CLAUDECODE` from the environment
  - times out after 300 s
  - uses the model alias `sonnet` by default, for speed
- **Prompts** (`server/prompts.ts`):
  - One shared "SVG illustrator" system prompt: one SVG only, no scripts, images or text, a painterly look, about 9 KB at most.
  - One user prompt per operation.
  - Tile prompts require full-bleed images with no frames, so tiles can sit next to each other.
  - Asset prompts require a transparent background.
- **Candidates.** There are 3 per generative step (`N_CANDIDATES` in `src/api.ts`).
  - Each candidate is a separate CLI call, all run in parallel, so results fill in one by one.
  - Variety comes from a variant hint per candidate: "natural interpretation" / "change composition and viewpoint" / "change palette and lighting".
- **Validating generated output** (`sanitizeSvg` in `src/shared/svg.ts`):
  - takes the `<svg>` element out of the reply
  - removes `<script>`, `<foreignObject>`, `on*` handlers and external or `javascript:` hrefs
  - makes sure the SVG has `xmlns` and `viewBox` and contains something drawable
  - retries once if the output is still invalid
  - images are shown through `<img>` data URLs, so even a missed script would not run
- **Masks are enforced in code.** For region modify (4), asset blend (8) and world compose (9/10), the model repaints the whole image. The server then keeps the original everywhere outside the mask and shows the model output only inside it (`clipOverlay`). This makes the spatial selections binding rather than just a request in the prompt.
- **Sketches reach the model as text.** Sketch strokes are simplified (one point every 4 px or more) and turned into SVG `<path>`s (`strokesToSvg`), which are included in the prompt.
- **Nesting SVGs.** SVGs are nested with namespaced ids (`namespaceIds`), so gradients don't clash when composing.
- **Size limit.** Any SVG sent to the model as context is capped at 40,000 characters (HTTP 413 above that). The cap matters because a tile grows with every clipped edit.

## Spatial tool steps
- **Regions (process 4).** You first write a description for each region, then drag one axis-aligned rectangle per description. `regionsToMasks` drops regions with no description or no rectangle, clamps them to the tile, and gives one mask per region. Masks are shown as black-and-white thumbnails.
- **Asset border (process 8).** This is a ring of adjustable width (8–96 units, default 24) centred on the edge of the placed asset's bounding box. Four rectangles make up the mask, shown as a yellow band.
- **Blend mask (processes 9–10).** These are bands 128 units wide, centred on every edge shared by two horizontally or vertically adjacent tiles. With no neighbours, no model call is made and the world is just the placed tiles.

## UI, layout and styling
- **Layout.** A dark theme with a top bar (title, three tabs, save status) and a left sidebar with tile and asset thumbnails. Clicking a tile makes it current. Tiles can be dragged into the World grid.
- **Tile Studio.**
  - A "New tile" panel switches between text and sketch.
  - The candidate panel has per-candidate spinners, Retry on error, Regenerate and Discard.
  - The current-tile panel has three edit modes (Sketch over, Edit regions, Place asset) and a version strip.
- **Sketch tool.** 12 colour swatches plus a custom colour, a 2–60 px brush, Undo and Clear. Drawing uses pointer events on an SVG overlay.
- **History view.**
  - The tree is laid out left to right with my own tidy-tree code.
  - Prompt nodes are text boxes, asset-prompt nodes have a dashed border, and image and asset nodes are thumbnails.
  - A side panel shows the extracted image and an editable prompt. It also holds the asset prompt field.
  - New candidates are added to the tree once the batch settles, and you choose one from the candidate grid.
- **World view.**
  - A 5×4 grid with HTML5 drag and drop: dropping onto a filled cell swaps the two tiles, double-click removes a tile.
  - A toggle overlays the blend mask.
  - The blend prompt field is followed by Compose or Recompose.
  - The newest world is shown large, with earlier worlds as thumbnails, plus an SVG download link.
- **Assets** are shown on a checkerboard so their transparency is visible.

## Data, persistence and stack
- **Stack.** Vite + React 19 + TypeScript frontend, Express 5 backend run with `tsx`, vitest tests for the deterministic tools. No UI or state libraries: state is plain React `useState` held in `App`.
- **Persistence.** The whole `Project` object (tiles with versions, assets, history nodes, layout, blend prompt, worlds) is saved as JSON to `data/project.json` 700 ms after the last change (`PUT /api/project`).
- **API.** `POST /api/op {op, variant, input}` → `{svg}` or `{error}`.
- **Shared types** are in `src/shared/types.ts`, named after the design identifiers.

## Did the design remind me of a published system?
Yes. The design strongly reminded me of **WorldSmith** (Dang, Mecke, Lehmann, Goller & Buschek, UIST 2023: "WorldSmith: Iterative and Expressive Prompting for World Building with a Generative AI"). As I remember it, WorldSmith lets users make tiles from text or sketches, edit regions with per-region prompts (inpainting), keep a node-based history of generations, compose tiles on a canvas, and blend them into one large world image with a diffusion model.

What I took from that memory rather than from the design:
- **The purpose and the names.** Reading the system as "world building from tiles" and the names *Tile World*, *World*, *Compose world*. The design's own identifiers point the same way, but my reading was reinforced by remembering the paper.
- **Blend-mask geometry.** Seams between adjacent tiles are bands the model fills in, like inpainting at the tile borders. I recall WorldSmith blending tiles this way.
- **Clipping edits to masks.** Keeping the original outside the selected regions copies how an image inpainting model behaves. I chose it on purpose so the SVG pipeline acts like the inpainting I remember from that system.
- **History as a tree.** Prompt nodes have their generated images as children, and branching alternatives from any node is like the "history" node view I recall.
- **Tiles placed on a canvas.** In the World view, tiles go onto a layout and are then recomposed. In my memory WorldSmith used a free-form canvas; I simplified it to a snapping grid, which is my own choice.

Choices that are **not** from WorldSmith and are specific to this build:
- SVG painted by an LLM instead of a diffusion model
- the 3-candidate parallel generation with variant hints
- the asset-border ring
- the sidebar layout, dark styling and JSON-file persistence
