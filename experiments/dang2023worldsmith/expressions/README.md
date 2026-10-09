# Tile World

![Screenshot of the rebuilt app](screenshot.webp)

A web app, built from `design.json`, for creating a visual world out of square image tiles. You can:

- generate tiles from text or from a sketch
- refine a tile by sketching over it, repainting selected regions, or blending in a placed asset
- branch alternatives and generate assets from a history graph
- lay tiles out on a grid and have a model blend the seams into one world image

The only model available is the local Claude Code CLI, so every image is an **SVG** that the model paints.

## Run

```bash
npm install
npm run build && npm start        # http://localhost:3001
# or, for development with hot reload:
npm run dev                       # http://localhost:5173 (proxies /api to :3001)
```

You need the `claude` CLI on your PATH and logged in. Optional environment variables: `MODEL` (default `sonnet`), `CLAUDE_BIN`, `PORT`.
Each model call takes about 15–30 s. Every generative step asks for 3 candidates in parallel.

```bash
npm run typecheck   # tsc
npm test            # vitest: the deterministic tool steps
```

## Swapping the model provider

All model steps go through `callModel()` in `server/model.ts`. It runs `claude -p --output-format json --tools ""` with `CLAUDECODE` removed from the environment. The prompts for each operation are in `server/prompts.ts`. Validation and the server-side mask enforcement are in `server/ops.ts`.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `[model generate]~` scene_prompt → tile_candidates* | `TileStudio.generateTile` → `POST /api/op generateTile` → `ops.runOp` / `prompts.generateTile` |
| 1 | `[human select]` → tile_image | `CandidateGrid` "Use this tile" → `actions.addTile` |
| 2 | `[human generate]` sketch_1 | `SketchCanvas` (blank paper, "From sketch") |
| 2 | `[model generate]~` → sketch_candidates* / `[human select]` | `TileStudio.generateFromSketch`, `prompts.generateFromSketch` |
| 3 | `[human generate]` sketch_2 over tile | `SketchCanvas` with tile background ("Sketch over") |
| 3 | `[model modify]~` / `[human select]` → tile_image_2 | `TileStudio.modifyWithSketch`, `prompts.modifyWithSketch`, `actions.addVersion` |
| 4 | `[human specify]` region_descriptions* / `[human select]` regions* | `RegionEditor` |
| 4 | `[tool translate]` → region_masks* | `regionsToMasks` (`src/shared/tools.ts`) |
| 4 | `[model modify]~` / `[human select]` → tile_image_3 | `prompts.modifyRegions`; output clipped to masks by `clipOverlay` |
| 5 | `[tool compose]` → history_1 | `composeHistory`, called after each process-1 batch |
| 6 | `[human select]` history_node / `[tool extract]` | `HistoryView.selectNode`, `extractFromNode` |
| 6 | `[human modify]` scene_prompt_2 | prompt textarea in the node panel |
| 6 | `[model modify]~` → alternative_candidates* | `HistoryView.generateAlternatives`, `prompts.modifyAlternative` |
| 6 | `[tool expand]` → history_2 / `[human select]` alternative_tile | `expandHistory`; "Use as new tile" |
| 7 | `[human select]` node / `[human specify]` asset_prompt | node panel, "New asset" field |
| 7 | `[model generate]~` → asset_candidates* / `[tool expand]` / `[human select]` asset | `HistoryView.generateAssets`, `prompts.generateAsset`, `expandHistory`, "Add to assets" |
| 8 | `[human compose]` composite_canvas / `[human select]` asset_border | `AssetComposer` (drag, resize, border slider), `composeCanvas`, `assetBorderMask` |
| 8 | `[human specify]` asset_blend_prompt / `[model modify]~` / `[human select]` → tile_image_4 | `TileStudio.blendAsset`, `prompts.blendAsset`; output clipped to the border ring |
| 9 | `[human compose]` image_tiles* + tile_layout / `[human specify]` blend_prompt | `WorldView` grid (drag from library) + blend prompt |
| 9 | `[tool translate]` → blend_mask | `layoutToBlendMask` |
| 9 | `[model compose]~` → world_image_1 | `WorldView.compose`, `prompts.composeWorld`, `placeTiles` + `clipOverlay` |
| 10 | `[human modify]` tile_layout_2 → `[tool translate]` → `[model compose]~` world_image_2 | move/swap/remove tiles, then "Recompose world"; earlier worlds are kept as versions |
