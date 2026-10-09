# PLAN — System X (sketch canvas with tag-guided generative paths)

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below the expressions is inferred; defaults were taken without waiting for confirmation (per instructions).

## Interpretation

A single infinite-ish **sketch board** (`canvas`) where a person draws strokes, writes **global tags**
(apply to whole board) and places **local tags** (text pinned to a board position). Generated sketches
are **SVG drawings** produced by a model (Claude, via the local `claude` CLI) and placed on the same board.
Every process is a *tool mode* of the same app; all `*_canvas_1` identifiers (sketch_canvas, semantic_canvas,
transformed_canvas, …) are successive versions of the one board, each committed as a history snapshot.

## Stack

- Frontend: Vite + React + TypeScript, board rendered as one `<svg>` (strokes as paths, sketches as `<image>` data-URIs = script-safe).
- Backend: Node + Express (TypeScript via `tsx`). All model calls through `callModel()` in `server/model.ts` (swap provider there).
- Model: `claude -p --output-format json` with `CLAUDECODE` removed, tools disabled, no session persistence; parallel calls capped at 4.
- Persistence: browser `localStorage` (board, history, branches). No database.

## Representations

| identifier | type (src/types.ts) | contents | owner |
|---|---|---|---|
| canvas (1,2,3) | `Board` | strokes, sketches, local tags, global tags | `src/store.ts` |
| global_tags* | `string[]` in `Board.globalTags` | free-text concepts applying everywhere | TagPanel |
| local_tags* | `LocalTag[]` | `{id,x,y,text}` pinned on board | Board |
| source_selection | `Rect` | drag rectangle | Board (tool `generate`) |
| style_choice | `Style` enum | line-art, ink, cartoon, technical, watercolor-like, geometric | Toolbar |
| generation_request | `GenerationRequest` | style + normalized strokes in region | `server/requests.ts` |
| generated_sketch (1,2) | `Sketch` with `versions[]` | SVG + provenance | store |
| semantic_path / transform_path / variation_path / style_path | `Point[]` | freehand path | Board |
| tag_weights* | `TagWeight[][]` | per sample point, normalized inverse-distance weights of local tags | `src/geometry.ts` |
| stroke_prompts* | `string[]` | one prompt per sample point | `src/compose.ts` |
| semantic_sketches* etc. | `Sketch[]` | SVGs placed along path | store |
| transform_selection / variation_selection / style_selection / focused_item | item ids | selection on the board | store.selection |
| transform_requests* / variation_requests* / style_requests* | records | per-point request | `src/compose.ts` |
| stamp_position | `Point` | click | Board |
| stamp_prompt | `string` | global + proximity-weighted local tags | `src/compose.ts` |
| lens_region | `Rect` | drag rectangle | Board |
| lens_request / lens_image | record / SVG | region SVG + nearby tags → reimagined region | server |
| source_parts* | `Part[]` | rectangles cut from sketches | Board (tool `remix`) |
| composite | SVG | user-arranged collage | RemixComposer |
| remix_request / remixed_sketch | record / SVG | | server |
| redraw_request | record | sketch SVG + user overlay strokes | RedrawEditor |
| history_data / timeline | `Snapshot[]` / timeline strip | | Timeline |
| moment | number (snapshot index) | | Timeline |
| branch_canvas | `Board` | restored snapshot as new branch | store |
| provenance_links / provenance_view | graph / node-link SVG | | ProvenancePanel |
| augmented_prompt | string | expanded tag prompt (model_2) | TagPanel |
| sketch_analysis | string | model_3 description of a sketch | Inspector |

## Transformations (process order)

| # | step | implementation |
|---|---|---|
| P1 | human compose | pen tool → strokes (`Board.tsx`) |
| P1 | human specify | global tags field (`TagPanel.tsx`), tag tool click → local tag |
| P2 | human select / specify | `generate` tool rectangle + style menu |
| P2 | tool compose → model_1 generate~ → tool compose | `composeGenerationRequest` → `/api/generate` → sketch placed in rect |
| P3 | human specify | `semantic` tool path |
| P3 | tool extract | `tagWeightsAlongPath` (`geometry.ts`), shown as bars |
| P3 | tool compose → model_1 generate~ → tool compose | `composeStrokePrompts` → `/api/generate` ×N → sketches along path |
| P4 | human select / specify / tool compose / model_1 modify~ / compose | `transform` tool: select sketch(es) then draw path → `/api/modify` kind `transform` |
| P5 | same with `variation` tool | `translateVariationPath` → `/api/modify` kind `variation` |
| P6 | same with `style` tool | `translateStylePath` → `/api/modify` kind `style` |
| P7 | human specify / compose / model_1 generate~ / compose | `stamp` tool click → `composeStampPrompt` → `/api/generate` |
| P8 | human select / compose / model_1 modify~ / compose | `lens` tool rectangle → `/api/modify` kind `lens` (region SVG + tags) |
| P9 | human select parts / human compose / tool compose / model_1 modify~ / compose | `remix` tool rectangles → RemixComposer drag collage → `/api/modify` kind `remix` |
| P10 | human modify / tool compose / model_1 modify~ (loop) | RedrawEditor overlay strokes → `/api/modify` kind `redraw`; versions kept, "Redraw again" |
| P11 | tool extract / translate / human select / compose | Timeline strip of snapshots → click → branch |
| P12 | human select / tool extract / translate | ProvenancePanel node-link of parents |
| P13 | model_2 expand~ | "Expand tags" → `/api/expand` |
| P14 | model_3 extract | "Analyze" on generated sketch → `/api/analyze` |

## Defaults chosen
- Images = SVG line drawings (only a text model is available).
- Path sampling: 4 points by default (adjustable 2–6).
- Generated outputs show loading placeholders on the board; every generated sketch has Regenerate / Delete; undo via history.
- Layout: left toolbar, center board, right inspector panel (tags, selection, provenance, analysis), bottom timeline.
