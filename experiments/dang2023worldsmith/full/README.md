# System X — multimodal world builder

![Screenshot of the rebuilt app](screenshot.webp)

Built from the Human-AI grammar design in `design.json`. You generate and refine image tiles from text, sketches
and painted regions. The app records every generation in a history tree that you can branch from. You can create
reusable assets and blend them into tiles, then arrange and blend all the tiles into one world image.

The design calls for a diffusion model. This build has no image model, so every model step asks the local
Claude Code CLI to **paint in SVG**. All images in the app are SVG documents.

## Run

```bash
npm install
npm run dev        # API on :8787 (Express) + UI on :5173 (Vite)
# or: npm run build && npm start   → http://localhost:8787
```

You need the `claude` CLI installed and logged in. Environment variables: `HAI_MODEL` (default `sonnet`) and
`HAI_TIMEOUT_MS` (default 240000). A model call takes about 10–35 s, and each candidate runs as a separate
parallel call.

Checks: `npm run typecheck`, `npm test` (unit tests for the tool steps and output validation), and
`npm run smoke` (calls every model operation through a running server and writes the SVGs to `/tmp/sx`).

## Provider swap point

`server/model.ts` → `callModel({system, prompt, role})`. This is the only place that talks to a model. It spawns
`claude -p --output-format json --tools "" --system-prompt …`, sends the prompt on stdin and removes `CLAUDECODE` from the environment.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| P1 Generate Tile from Text | `[model generate]~` | `generate-tile` in `server/prompts.ts`; `Editor.genText` |
| | `[human select]` | `CandidateGallery` → `store.chooseCandidate` (sets `Tile.image`) |
| P2 Generate Tile from Sketch | `[human generate]` sketch | `Stage` with paint tool, Sketch tab with blank canvas |
| | `[model generate]~` | `generate-from-sketch`; `strokesToSvg` hands the sketch to the model |
| | `[human select]` | `CandidateGallery` |
| P3 Refine Tile with Sketch | `[human generate]` | Sketch tab, "Draw over the current tile" |
| | `[model modify]~` | `modify-with-sketch` |
| P4 Refine with Painted Regions | `[human specify]` region_descriptions | region list in the Paint regions tab |
| | `[human select]` regions | brush painting per region on `Stage` |
| | `[tool translate]` → region_masks | `strokesToMask` in `src/tools.ts` ("Show binary masks" previews it) |
| | `[model modify]~` | `modify-regions` → fragment, then `clipToMask` (`src/requests.ts`) |
| P5 Record Generation History | `[tool compose]` | `store.runGeneration` (adds a node only when the inputs changed, via `inputsKey`) |
| P6 Branch from History | `[human select]` history_node | click a node in `HistoryTree` |
| | `[tool extract]` | `store.restoreNode` (restores the image, prompt, regions and mode) |
| | `[human modify]` + `[model modify]~` | edit the description → "Generate alternatives from selected node" → `modify-branch` |
| | `[tool expand]` | `store.runGeneration` (new child of the selected node) |
| P7 Create Reusable Asset | `[human select]` + `[human specify]` | "+ Asset branch" → New asset tab (canvas cleared) |
| | `[model generate]~` / `[tool expand]` | `generate-asset` / `runGeneration` |
| | `[human select]` → asset | "Save as asset" → `Project.assets` (sidebar library) |
| P8 Blend Asset into Tile | `[human compose]` | drag from the library onto the stage, move and resize → `composeAsset` |
| | `[human select]` asset_border | "Paint border" brush → `strokesToMask` |
| | `[human specify]` | asset_blend_prompt field |
| | `[model modify]~` | `blend-asset` → fragment clipped to the border |
| P9 Blend Tiles into World | `[human compose]` | `WorldView` (include tiles, drag, resize) |
| | `[human specify]` | blend_prompt field |
| | `[tool translate]` → blend_mask | `blendMask` in `src/tools.ts` ("Show blend mask") |
| | `[model compose]~` | `compose-world` + `composeWorldSvg` (tiles with feathered edges over the model's fill) |
| P10 Revise World Composition | `[human modify]` → translate → compose | move tiles, change the prompt or a tile image, then "Blend again"; every round is kept in `World.rounds` |
