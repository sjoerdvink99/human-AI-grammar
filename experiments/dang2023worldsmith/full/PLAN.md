# PLAN — System X (multimodal world-building tool)

Design: `design.json` (10 processes, no references, no images).

## Key constraint and default taken

The design names a *diffusion model*. No image model is available — only the local Claude Code CLI.
**Default chosen:** every model step asks Claude for **SVG** illustrations. All `visual` artifacts are SVG strings
(tiles 512×512, world canvas 1600×900). Sketches and painted regions are captured on an HTML canvas over the
image and handed to the model as SVG strokes / mask rectangles, so the model "sees" them as text.
Inpainting-style steps (painted regions, asset borders, empty space between tiles) are enforced in code: the model
returns only new content and a tool step clips it to the mask, so content can only change inside the mask.

## Stack (empty repo → minimal stack)

- Frontend: Vite + React + TypeScript, Zustand for state.
- Backend: Express (TypeScript via `tsx`). One function `callModel()` in `server/model.ts` spawns
  `claude -p --output-format json` with `CLAUDECODE` removed — the single provider swap point.
- Persistence: project JSON on disk (`data/project.json`), autosaved from the client.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| scene_prompt | `string` | overall scene description of the selected tile | `src/types.ts` (`Tile.scenePrompt`) |
| tile_candidates | `Candidate[]` | SVG candidates from text | `HistoryNode.candidates` |
| tile_image | `Svg` (string) | chosen image of a tile; versions = history nodes | `Tile.image` |
| sketch_prompt | `string` | description accompanying a sketch (same field, sketch mode) | `Tile.scenePrompt` |
| sketch | `Stroke[]` → SVG | rough drawing (blank canvas or over the tile) | `src/types.ts` `Stroke` |
| sketch_candidates | `Candidate[]` | sketch-guided candidates | `HistoryNode.candidates` |
| sketch_tile | `Svg` | chosen sketch-guided image → becomes tile image | `Tile.image` |
| region_descriptions | `RegionSpec[]` (`description`) | text per element to place | `src/types.ts` |
| regions | `RegionSpec.strokes` | painted brush areas per description | `src/types.ts` |
| region_masks | `Mask` (rects on 64×64 grid) | binary masks from painted areas | `src/tools.ts` |
| region_candidates | `Candidate[]` | inpainted candidates | `HistoryNode.candidates` |
| history | `HistoryNode` tree per tile | inputs + candidates of every generation | `Tile.history` |
| history_node | `string` id | selected node in Tree View | `Tile.selectedNodeId` |
| alternative_candidates / alternative_tile | `Candidate[]` / `Svg` | candidates from a revisited node / chosen one | history |
| asset_prompt | `string` | description of a reusable asset | editor state |
| asset_candidates / asset | `Candidate[]` / `Asset` | asset candidates / chosen asset in library | `Project.assets` |
| composite_canvas | `Placement` + derived SVG | tile with asset dragged on it | `src/tools.ts` `composeAsset` |
| asset_border | `Stroke[]` → `Mask` | painted border region around the asset | editor state |
| asset_blend_prompt | `string` | how the asset should fit | editor state |
| asset_blend_candidates | `Candidate[]` | blended candidates | history |
| other_tile_images / image_tiles | `Tile[]` with images | tiles of the world | `Project.tiles` |
| tile_layout | `Record<tileId, Rect>` | positions and sizes on global canvas | `World.layout` |
| blend_prompt | `string` | description connecting the scenes | `World.blendPrompt` |
| blend_mask | `Mask` (rects) | empty space between tiles | `src/tools.ts` `blendMask` |
| world_image | `WorldRound[]` | blended world image, every round kept | `World.rounds` |

## Transformations (process order)

| # | step | implementation | file |
| --- | --- | --- | --- |
| P1 | model generate~ | `POST /api/model/generate-tile` → `prompts.generateTile` | server/prompts.ts |
| P1 | human select | `CandidateGallery` "Use" | src/components/CandidateGallery.tsx |
| P2 | human generate (sketch) | `DrawCanvas` on blank canvas | src/components/DrawCanvas.tsx |
| P2 | model generate~ | `generate-from-sketch` | server/prompts.ts |
| P3 | human generate (sketch over tile) | `DrawCanvas` over tile | DrawCanvas |
| P3 | model modify~ | `modify-with-sketch` | server/prompts.ts |
| P4 | human specify (region descriptions) | region list in `RegionsPanel` | src/components/Editor.tsx |
| P4 | human select (paint regions) | brush per region on `DrawCanvas` | DrawCanvas |
| P4 | tool translate | `strokesToMask` | src/tools.ts |
| P4 | model modify~ | `modify-regions` (+ `clipToMask` composite) | server/prompts.ts, src/tools.ts |
| P5 | tool compose | `recordGeneration` (dedup on unchanged inputs) | src/store.ts |
| P6 | human select node / tool extract | `HistoryTree` click → `restoreNode` | src/components/HistoryTree.tsx, store |
| P6 | human modify / model modify~ | prompt edit → "Generate alternatives from node" → `modify-branch` | Editor, prompts |
| P6/P7 | tool expand | `recordGeneration` with parent = selected node | store |
| P7 | human select / specify / model generate~ | "New asset branch" → `generate-asset` | Editor, prompts |
| P8 | human compose | drag asset from `AssetLibrary` onto tile, move/resize | Editor |
| P8 | human select (border) | brush on composite | DrawCanvas |
| P8 | model modify~ | `blend-asset` (+ clip to border) | prompts, tools |
| P9 | human compose | `WorldCanvas` drag/resize tiles | src/components/WorldCanvas.tsx |
| P9 | human specify | blend prompt field | WorldCanvas |
| P9/P10 | tool translate | `blendMask(layout)` | src/tools.ts |
| P9/P10 | model compose~ | `compose-world` + `composeWorldSvg` (feathered tiles over model fill) | prompts, tools |
| P10 | human modify | move/resize tiles, edit prompt, swap tile image, "Blend again"; rounds kept | WorldCanvas |

## Open choices and defaults taken

- Model: `sonnet` via CLI (`HAI_MODEL` env overrides); 3 candidates per request, each a parallel call (`HAI_CANDIDATES`).
- Layout: three-column app — tiles + assets (left), editor with mode tabs + candidates (center), history tree (right); a top tab switches to the World view.
- Persistence: server-side JSON file, autosave.
- Generation history per tile; asset library global.
