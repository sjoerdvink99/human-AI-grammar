# PLAN — "System X": generative shared meeting environments

Design: `design.json` (7 processes, no references, no images).

## Stack (repository was empty — recommended default taken)

- **Frontend**: Vite + React + TypeScript (`client/`). All rendering/compositing (tool_1) happens on HTML canvases in the browser.
- **Backend**: Node + Express + `ws` in TypeScript run with `tsx` (`server/`). Holds the shared room state and is the only place model calls happen.
- **Models**: every model step calls `claude -p --output-format json` (CLAUDECODE removed from env) through one function `callModel()` in `server/model.ts`. Images are passed by writing a PNG to a temp dir and allowing the `Read` tool. Swapping provider = replacing `callModel`.
- **Visual outputs of "diffusion" models**: Claude cannot emit pixels, so image models emit **SVG** which the client rasterizes; the rasterized result is then blended with the real pixels (preserved backgrounds, inpainted holes, edited regions) with feathered masks — so "inpainting" really only replaces the masked area.
- **Person segmentation (tool_1 extract)**: MediaPipe `ImageSegmenter` (selfie segmenter, model file downloaded into `client/public/models`), deterministic, runs live in the browser. Fallback: an elliptical portrait mask.
- **Multi-party video**: each browser tab joins the room over WebSocket and streams its segmented person cutout (WebP with alpha, ~8 fps). A participant may join with a webcam or with an image/video file (for testing with one camera).
- **Persistence**: in-memory on the server (history survives page reloads, not server restarts).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| video_feeds | `MediaStream`/`HTMLVideoElement` per local participant | live webcam (or file) | `client/src/media/source.ts` |
| participants | `Participant[]` with live cutout canvas per id | person cutouts streamed in the room | `client/src/media/segmenter.ts`, `client/src/state.ts` |
| video_backgrounds (v1 holed, v2 inpainted) | `{participantId, png}` | background frame with person removed / filled | `client/src/processes/p1_prepare.ts` |
| meeting_activity, meeting_theme | `string` | user text | `client/src/components/GeneratePanel.tsx` |
| composition_settings | `CompositionSettings {preserve: Record<pid, 0..1>, keep: 'center'|'full'}` | how much of each background to preserve | `shared/types.ts` |
| video_layout | `VideoLayout = Record<pid,{x,y,scale}>` (normalised) | participant placement | `shared/types.ts` |
| masked_backgrounds | canvas + list of preserved rects | arranged backgrounds with gaps | `client/src/processes/p2_blended.ts` |
| prompt_details | `PromptDetails {objects[], style[], lighting, palette[]}` validated JSON | model_1 suggestions | `server/prompts.ts` |
| generation_prompt / image_prompt / restyle_prompt | `string` | composed prompt | `client/src/processes/composePrompt.ts` |
| blended_environment / uploaded_environment | PNG data URL (+ source SVG) | environment image, versioned via history | `client/src/state.ts` |
| foreground_objects / prior_foreground_objects | `ForegroundObject {label, polygon, png}`[] | cut-out layers drawn above participants | `client/src/processes/segmentForeground.ts` |
| blended_scene / uploaded_scene / recalled_scene | live canvas | env + participants + foreground | `client/src/components/Stage.tsx` |
| scene_history | `SavedDesign[] {id, env, layout, foreground, label, time}` | history | `server/room.ts` |
| restyle_instruction, restyle_settings | `string`, `{structure: 0..1}` | process 4 input | `client/src/components/RestylePanel.tsx` |
| edit_region | `{x,y,w,h}` normalised | rectangle drawn on stage | `client/src/components/Stage.tsx` |
| edit_instruction | `string` | process 5 input | `client/src/components/EditPanel.tsx` |
| saved_design / recalled_* | `SavedDesign` | process 7 | `client/src/components/HistoryPanel.tsx` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | tool_1 extract | `segmenter.ts` live mask → person cutout + holed background |
| 1 | model_2 modify~ | `POST /api/inpaint-background` → `prompts.inpaintBackground` (SVG patch) → client feather-blends into hole |
| 2 | human specify | `GeneratePanel` (activity, theme, preserve sliders) + dragging participants on `Stage` |
| 2 | tool_1 translate | `buildMaskedBackgrounds()` |
| 2 | model_1 expand~ | `POST /api/expand` → `prompts.expand` |
| 2 | tool_1 compose | `composePrompt()` |
| 2 | model_2 generate~ | `POST /api/generate-environment` → `prompts.inpaintEnvironment` (SVG) → `blendPreserved()` |
| 2 | model_5 extract | `POST /api/segment` → `prompts.segment` (polygons) → `cutForeground()` |
| 2 | tool_1 compose | `Stage` render loop |
| 2 | tool_1 compose | `saveToHistory()` → server history |
| 3 | human specify | `PriorPanel` (upload, activity, theme, structure strength, layout) |
| 3 | model_1 expand~ / tool_1 compose | same as 2 |
| 3 | model_3 modify~ | `POST /api/restyle` → `prompts.restyle` (structure-conditioned SVG) |
| 3 | model_5 extract / tool_1 compose | same as 2 |
| 4 | human specify | `RestylePanel` |
| 4 | model_1 expand~ / tool_1 compose / model_3 modify~ / model_5 / compose | as 3, input = current environment; "Restyle again" repeats |
| 5 | human select | drag a rectangle on `Stage` in "Edit region" mode |
| 5 | human specify | `EditPanel` instruction |
| 5 | model_4 modify~ | `POST /api/edit-region` → `prompts.editRegion` (SVG for region) → `pasteRegion()` |
| 5 | model_5 extract / tool_1 compose | same |
| 6 | human modify | drag / wheel-scale participants on `Stage` |
| 6 | tool_1 modify | `autoLayout()` – seat participants behind foreground objects |
| 6 | tool_1 compose | `Stage` |
| 7 | human select | `HistoryPanel` thumbnails |
| 7 | tool_1 extract | `restoreDesign()` |
| 7 | tool_1 compose | `Stage` |

Generative steps (`~`) show a progress state, can be retried, and their results are previewed; environments are committed to history only after the user keeps them (process 2's final compose is automatic per design; a "Discard" removes it).

## Open choices (defaults taken)

Model provider: Claude CLI (`CLAUDE_MODEL` env, default `sonnet`). Canvas 1024×576. Single shared room. In-memory persistence. Layout: stage left, tabbed control panel right (Generate / From image / Restyle / Edit / Layout / History).
