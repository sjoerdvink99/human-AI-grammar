# PLAN — System X (interior design exploration)

The design was loaded with `design design.json`. All three processes parse; the design lists no references and no images.

## Stack (empty repo → minimal)
- **Backend:** Node 20 + Express (only one dependency). The ES modules are plain JS with JSDoc types and `// @ts-check`.
- **Frontend:** a static `public/` (HTML + vanilla JS + CSS) served by Express, with no build step.
- **Model provider:** a single `callModel()` in `server/model.js` runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swapping providers means changing only this function.
- **Persistence:** projects are kept in memory, with uploaded and generated files under `data/`.
- **Tests:** `node --test` for the deterministic tool steps.

### Constraint: no vision, depth, or diffusion models are available
Every model step goes through the Claude CLI:
- **model_1 (segmentation):** Claude reads the photo with its `Read` tool and returns labeled polygons as validated JSON.
- **model_2 (depth):** Claude reads the photo and returns a coarse 12×16 depth grid as validated JSON.
- **model_4 (image generation conditioned on segmentation + depth):** Claude returns an SVG rendering whose structure follows the segmentation polygons and is shaded by depth. The SVG is sanitized and validated. It is not photorealistic; this is the main gap from the design.

## Representations
| id | type | contents | file |
|---|---|---|---|
| room_image | `{path,url,width,height}` | uploaded photo | server/state.js, public/app.js |
| segmentation_map | `{segments:[{label,polygon:[[x,y]]}]}` (x,y normalized) | labels from a fixed set (wall, floor, ceiling, window, door, …) | server/pipeline.js |
| depth_map | `{rows:12,cols:16,values:number[][]}` with 0 = near and 1 = far | coarse depth | server/pipeline.js |
| requirements | string | the user's text requirements | public form → project.requirements[] (versioned) |
| controls | `{adherence:0..1, newRatio:0..1, batchSize:2..8}` | adherence to the room, share of new directions, batch size | project.controls[] (versioned) |
| preferred_prompts | `[{prompt, weight, designId}]` | prompts behind liked/bookmarked designs | server/tools.js expandPreferred |
| new_directions | string[] | short design-direction phrases | server/pipeline.js expandDirections |
| image_prompts | `[{text, source:'new'|'preferred', direction}]` | composed prompts | server/tools.js compose |
| designs | `[{id, round, prompt, svgUrl, status}]` | a batch of renderings | server/pipeline.js generateDesign |
| liked_bookmarked | `{[designId]:{liked,bookmarked}}` | user selection | public/app.js → /api/.../feedback |

## Transformations
| # | actor op | function | file |
|---|---|---|---|
| P1 | model_1 extract | `extractSegmentation` | server/pipeline.js |
| P1 | model_2 extract | `extractDepth` | server/pipeline.js |
| P2/P3 | model_3 expand~ | `expandDirections` (P2 includes the room image; P3 does not, as in the expressions) | server/pipeline.js |
| P2/P3 | tool compose | `composeImagePrompts` | server/tools.js |
| P2/P3 | model_4 generate~ | `generateDesign` (×batch, in parallel) | server/pipeline.js |
| P3 | human select | like ♥ / bookmark ★ buttons on each design card | public/app.js |
| P3 | tool expand | `expandPreferred` (runs on every like/bookmark change) | server/tools.js |
| P3 | human modify | requirements textarea plus sliders for adherence and the new-direction ratio; "Generate more" closes the loop | public/app.js |

## Triggers
- P1 runs automatically after upload.
- P2 runs from the "Generate designs" button, using defaults or the user's edits.
- P3 repeats every time the user presses "Generate more". Every earlier round stays visible as a history of rounds.

## Open choices (defaults taken)
- Layout: the room panel (photo plus segmentation and depth overlays) sits on the left, the controls in a sidebar, and design rounds in a grid on the right.
- Defaults: adherence 0.7, new-direction ratio 1.0 on the first round (no preferences yet) and 0.5 afterwards, batch 4.
- Weights: a like counts 1 and a bookmark counts 2 when sampling preferred prompts.
