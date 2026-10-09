# PLAN — "System X" (tile-based image world builder)

The design has 10 processes, no goal/description, no representation descriptions, no references and no images.
Inferred purpose: a user builds a visual "world" out of square image **tiles**. Tiles are generated from text,
from sketches, refined with sketches, regions and placed assets, tracked in a **history graph**, and finally
laid out on a grid and blended into one **world image** by a model.

## Key constraint: no image model
Only the local Claude Code CLI is available. Every `visual` artifact is therefore an **SVG image** (512×512
viewBox for tiles) written by the model. All model steps go through one function `callModel()` in
`server/model.ts` (spawns `claude -p --output-format json --tools ""` with `CLAUDECODE` removed), so a real
image model can be swapped in later.

## Stack (repo was empty)
- Vite + React + TypeScript frontend (`src/`), Express backend (`server/`, run with `tsx`), vitest for tool tests.
- Persistence: whole project saved as JSON in `data/project.json` via `PUT /api/project` (debounced).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| scene_prompt | `string` on `Tile.prompt` / prompt bar | text describing a tile's scene | `src/shared/types.ts`, `src/App.tsx` |
| tile_candidates | `Candidate[]` | N SVG tiles generated from the scene prompt | `src/components/CandidateGrid.tsx` |
| tile_image (1–4) | `Tile` with `versions[]` | the current tile; versions 2/3/4 are sketch/region/asset edits | `src/shared/types.ts` |
| sketch_prompt | `string` | text accompanying a sketch | `src/views/TileStudio.tsx` |
| sketch_1 / sketch_2 | `Stroke[]` → SVG paths | free-hand strokes on a canvas (blank or over tile) | `src/components/SketchCanvas.tsx` |
| sketch_candidates (1,2) / sketch_tile | `Candidate[]` / `Tile` | | |
| region_descriptions | `RegionSpec.description[]` | one text per region | `src/components/RegionEditor.tsx` |
| regions | `RegionSpec.rect` (display px) | rectangles dragged on the tile | `RegionEditor.tsx` |
| region_masks | `Mask` (rects in 512 SVG units + mask SVG) | from `regionsToMasks()` | `src/shared/tools.ts` |
| region_candidates | `Candidate[]` | | |
| history | `HistoryGraph` (nodes+edges) | prompt nodes → image/asset nodes | `src/shared/types.ts`, `src/views/HistoryView.tsx` |
| history_node | `selectedNodeId` | selection in the tree | `HistoryView.tsx` |
| alternative_candidates / alternative_tile | `Candidate[]` / `Tile` | | |
| asset_prompt / asset_candidates / asset | `string` / `Candidate[]` / `Asset` | isolated object SVGs, transparent bg | |
| composite_canvas | `Placement` + tile → composite SVG | asset dragged/scaled onto tile | `src/components/AssetComposer.tsx`, `tools.ts` |
| asset_border | ring width around placed asset | | `AssetComposer.tsx` |
| asset_blend_prompt / asset_blend_candidates | | | |
| other_tile_images / image_tiles | tiles from the library | | `src/views/WorldView.tsx` |
| tile_layout (1,2) | `LayoutCell[]` (tileId, col, row) | grid placement | `WorldView.tsx` |
| blend_prompt | `string` | | |
| blend_mask (1,2) | `Mask` of seam bands | from `layoutToBlendMask()` | `tools.ts` |
| world_image (1,2) | `WorldVersion[]` | composed SVG, earlier versions kept | `WorldView.tsx` |

## Transformations

| P | step | implementation |
|---|---|---|
| 1 | model generate~ | `POST /api/op/generateTile` → `ops.generateTile` |
| 1 | human select | `CandidateGrid` "Use this" → new Tile |
| 2 | human generate (sketch) | `SketchCanvas` on blank canvas |
| 2 | model generate~ | `ops.generateFromSketch` |
| 3 | human generate (sketch over tile) | `SketchCanvas` with tile background |
| 3 | model modify~ | `ops.modifyWithSketch` → new tile version |
| 4 | human specify / select | `RegionEditor` descriptions + drag rectangles |
| 4 | tool translate | `regionsToMasks()` |
| 4 | model modify~ | `ops.modifyRegions` (output clipped to masks) |
| 5 | tool compose | `composeHistory()` after each P1 generation |
| 6 | human select / tool extract | `HistoryView` click → `extractFromNode()` |
| 6 | human modify | edit extracted prompt |
| 6 | model modify~ | `ops.modifyAlternative` |
| 6 | tool expand | `expandHistory()` |
| 6 | human select | pick alternative → tile |
| 7 | human select / specify | node + asset prompt |
| 7 | model generate~ | `ops.generateAsset` |
| 7 | tool expand / human select | `expandHistory()`, pick → Asset library |
| 8 | human compose / select / specify | `AssetComposer` drag/scale, border width, prompt |
| 8 | model modify~ | `ops.blendAsset` (output clipped to border ring) |
| 9 | human compose / specify | `WorldView` grid layout + blend prompt |
| 9 | tool translate | `layoutToBlendMask()` |
| 9 | model compose~ | `ops.composeWorld` (tiles placed exactly, model fills seam bands) |
| 10 | human modify → tool translate → model compose~ | move tiles, "Recompose" → `world_image_2` (versions kept) |

## Open choices (defaults taken)
- Model: Claude via CLI, `sonnet` alias by default (env `MODEL`), 3 candidates per generative step (`N_CANDIDATES` in `src/api.ts`), one CLI call per candidate run in parallel so candidates appear progressively.
- Visual medium = sanitized SVG, displayed via `<img>` data URLs.
- Layout: left sidebar (tile + asset libraries), three tabs: Tile Studio, History, World.
- Persistence: server JSON file.
