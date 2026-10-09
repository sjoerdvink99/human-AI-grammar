# PLAN — System X (voice-driven 3D scene editor with AI suggestions)

The design has no goal, description, representation descriptions, references or images. From the
expressions I infer: a 3D scene (`scene: artifact spatial`) is edited by a user who speaks a request;
the system renders the scene, extracts object parameters, asks a model for *suggestions*, shows them
as widgets, and compiles each suggestion into executable *actions*. Add-actions are resolved against
an asset library that a vision model has labelled from thumbnails. The user can apply, regenerate or
undo suggestions, and can also edit objects directly and add assets manually.

## Stack (repository was empty)

- Client: Vite + TypeScript + three.js (OrbitControls, TransformControls). No UI framework; small DOM modules.
- Server: Node + Express, run with `tsx`. Model calls through `server/model.ts › callModel()` which spawns
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
- Tests: `vitest` for the deterministic tools (extract, execute, select, validation).

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| assets | `Asset[]` (spatial*) | library of procedural 3D models (parts = primitives with pos/size/color) | `shared/assets.ts` |
| thumbnails | `Map<assetId, PNG>` (visual*) | offscreen renders of each asset | `client/thumbnails.ts`, `data/thumbnails/` |
| asset_labels | `AssetLabel[]` (label record*) | `{assetId,name,category,description,tags,colors,style}` from vision model | `shared/types.ts`, `data/asset_labels.json` |
| scene | `Scene` (spatial) | `{objects: SceneObject[]}` with assetId, position, rotationY, scale, color tint | `shared/types.ts`, `client/sceneStore.ts` |
| voice_request | audio | microphone speech | `client/voice.ts` |
| request | `string` (language) | transcript, editable | `client/main.ts` |
| scene_view | PNG (visual) | screenshot of the 3D canvas | `client/viewer.ts › captureSceneView` |
| object_parameters | `ObjectParameters[]` (record*) | per object: id, name, position, rotation, scale, bbox | `shared/tools.ts › extractObjectParameters` |
| suggestions | `Suggestion[]` (record*) | `{id,title,description,rationale}` | `shared/types.ts` |
| suggestion_widgets | DOM cards (visual*) | card per suggestion with apply/regenerate/undo | `client/widgets.ts` |
| actions | `ActionSet[]` (record*) | per suggestion: list of ops `add/move/rotate/scale/recolor/remove` | `shared/types.ts` |
| add_action | `AddOp` | one add op picked from actions | `shared/tools.ts › selectAddActions` |
| asset_query | `AssetQuery` (instruction record) | `{category,description,tags,size}` | `server/prompts.ts` |
| matched_asset | `assetId` | asset chosen for the query | `server/routes.ts` |
| selected_suggestion / regenerate_target / undo_target | suggestion id (selection) | which widget was clicked | `client/widgets.ts` |
| object_selection | selected object id (selection spatial) | click in 3D view | `client/viewer.ts` |
| manual_assets | `Asset[]` with built-in catalog category | same library, browsed by hand | `shared/assets.ts` |
| asset_category | category value (categorical) | buttons | `client/manualPanel.ts` |
| asset_previews | thumbnails of that category (visual*) | gallery | `client/manualPanel.ts` |
| manual_asset_choice | asset id | click in gallery | `client/manualPanel.ts` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | [tool translate] assets → thumbnails | `client/thumbnails.ts › renderThumbnails` (offscreen three.js), uploaded to `/api/thumbnails` |
| 1 | [model_1 extract]~ thumbnails → asset_labels | `server/routes.ts POST /api/label-assets` → `prompts.labelAssetPrompt` (vision, Read tool on PNGs) |
| 2 | [model_2 translate] voice_request → request | `client/voice.ts › transcribe()` (browser speech recognition; typed fallback) |
| 2 | [tool translate] scene → scene_view | `viewer.captureSceneView()` |
| 2 | [tool extract] scene → object_parameters | `shared/tools.ts › extractObjectParameters` |
| 2 | [model_1 generate]~ → suggestions | `POST /api/suggestions` → `prompts.generateSuggestionsPrompt` |
| 2 | [tool translate] suggestions → suggestion_widgets | `client/widgets.ts › renderSuggestionWidgets` |
| 2 | [model_1 translate]~ suggestions → actions | `POST /api/actions` → `prompts.translateActionsPrompt` (one call per suggestion, in parallel) |
| 3 | [tool select] actions → add_action | `shared/tools.ts › selectAddActions` (server, after actions are produced) |
| 3 | [model_1 generate]~ add_action → asset_query | `prompts.assetQueryPrompt` |
| 3 | [model_3 match] asset_query + labels → matched_asset | `prompts.matchAssetPrompt` (separate model config, validated id; keyword fallback) |
| 4 | [human select] widget → selected_suggestion | "Apply" button on a card |
| 4 | [tool execute] → scene (loop back) | `shared/tools.ts › executeActions` |
| 5 | [human select] widget → regenerate_target | "Regenerate" button |
| 5 | [tool translate]/[tool extract] → scene_view_2, object_parameters_2 | same functions, re-run on current scene |
| 5 | [model_1 translate]~ → actions_2 | `POST /api/actions` for the one suggestion |
| 6 | [human select] → undo_target; [tool execute] → scene_2 | "Undo" on applied card → `undoActions` (restores snapshot) |
| 7 | [human select] object_selection; [human modify] → scene_3 | click object, TransformControls drag (move/rotate/scale), color picker, delete |
| 8 | [human select] category; [tool select] previews; [human select] choice; [tool execute] → scene_4 | "Add asset" panel |

## Discrepancies / interpretation

- Process 4 ends in `scene_1` (a loop), process 6 produces `scene_2`. I treat applying a suggestion as
  executing its actions into the scene while keeping a snapshot (so the suggestion can be undone);
  the loop lets the user apply further suggestions. Undo restores the pre-apply snapshot of that suggestion.
- `model_2` is speech recognition. Claude cannot transcribe audio and no local Whisper is installed, so
  model_2 is the browser's Web Speech API behind `transcribe()`; the transcript is shown editable, with a
  typed fallback. All other model steps call the Claude CLI.
- `model_3 match` is normally an embedding model; Claude CLI has no embeddings, so model_3 is a separate
  Claude configuration (haiku, ranking prompt) constrained to return an id from the library; validated.

## Defaults chosen (no confirmation step — experiment)

- Model provider: Claude Code CLI; model_1 = `sonnet`, model_3 = `haiku` (env-overridable).
- Persistence: labels + thumbnails cached in `data/`; scene in browser localStorage.
- Layout: left = asset panel, center = 3D viewport, right = voice request + suggestion cards.
