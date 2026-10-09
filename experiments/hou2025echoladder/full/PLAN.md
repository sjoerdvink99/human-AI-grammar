# PLAN — System X (voice-driven VR scene authoring)

Design: `design.json` (8 processes, no references, no images).

## Stack (repository was empty — recommended default taken)

- **Frontend**: Vite + TypeScript + three.js (WebGL editor in the browser, `Enter VR` via WebXR with controller ray interaction). Plain DOM for 2D panels — no UI framework.
- **Backend**: Node 20 + Express (TypeScript via `tsx`).
- **model_1 (vision-language model)**: local Claude Code CLI, `claude -p --output-format json`, CLAUDECODE removed from env, images passed as file paths and read with the `Read` tool. All calls go through `server/llm.ts → callModel()` so the provider can be swapped.
- **model_2 (speech recognition)**: Whisper (`Xenova/whisper-tiny.en`) via `@huggingface/transformers` in Node. Browser records mic, decodes to 16 kHz mono PCM with Web Audio, posts the samples.
- **model_3 (sentence embedding)**: `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, cosine similarity.
- **tool**: the three.js scene runtime (render top view, extract parameters, execute actions) + server-side deterministic code.
- **Persistence**: JSON files in `data/` (asset labels, thumbnails, current scene). Scene also autosaved.

## Representations

| id | type | contents | file |
|---|---|---|---|
| assets | `AssetDef[]` | procedural 3D models built from primitives (id, parts) | `shared/assets.ts` |
| thumbnails | PNG per asset | 3/4-view renders | `client/thumbnails.ts`, `data/thumbnails/` |
| asset_labels | `AssetLabel[]` `{assetId,name,category,labels[]}` | validated JSON from model_1 | `server/annotate.ts`, `data/asset_labels.json` |
| scene | `SceneState {objects: SceneObject[]}` | the authored scene | `client/scene.ts` |
| voice_request | `Float32Array` 16 kHz | recorded audio | `client/voice.ts` |
| request | `string` | transcript (editable before sending) | `client/main.ts` |
| scene_view | PNG data URL | orthographic top-down render | `client/scene.ts → renderTopView()` |
| object_parameters | `ObjectParameters[]` | id, name, assetId, position, rotation, scale, color, material | `client/scene.ts → extractObjectParameters()` |
| suggestions | `Suggestion[]` `{id,title,description}` | 3 alternatives | `server/suggest.ts` |
| suggestion_widgets | DOM cards + VR canvas panels | one per suggestion with Apply/Undo/Regenerate | `client/widgets.ts`, `client/vr.ts` |
| actions | `Action[]` per suggestion (`add`/`modify`/`delete`) | validated against schema and existing ids | `shared/types.ts`, `server/actions.ts` |
| add_action | `AddAction` | an action of type `add` | `server/retrieve.ts` |
| asset_query | `{category, description}` | model_1 output | `server/retrieve.ts` |
| matched_asset | `assetId` | best embedding match | `server/retrieve.ts` |
| selected_suggestion / undo_target / regenerate_target | suggestion id | widget clicks | `client/main.ts` |
| object_selection | selected scene object id | click / controller ray | `client/editor.ts` |
| manual_assets | asset library | same library as `assets` | `client/library.ts` |
| asset_category | category string | tab/button | `client/library.ts` |
| asset_previews | thumbnails of category | grid | `client/library.ts` |
| manual_asset_choice | assetId | grid click | `client/library.ts` |

## Transformations

| P | step | implementation | file |
|---|---|---|---|
| 1 | tool translate assets→thumbnails | `renderThumbnails()` in admin page | `client/admin.ts` |
| 1 | model_1 extract thumbnails→asset_labels | `POST /api/annotate` → `annotateAsset()` | `server/annotate.ts` |
| 2 | model_2 translate voice→request | `POST /api/transcribe` → `transcribe()` | `server/speech.ts` |
| 2 | tool translate scene→scene_view | `renderTopView()` | `client/scene.ts` |
| 2 | tool extract scene→object_parameters | `extractObjectParameters()` | `client/scene.ts` |
| 2 | model_1 generate →suggestions | `generateSuggestions()` | `server/suggest.ts` |
| 2 | tool translate suggestions→widgets | `renderWidgets()` | `client/widgets.ts` |
| 2 | model_1 translate suggestions→actions | `translateToActions()` (one call per suggestion, parallel) | `server/actions.ts` |
| 3 | tool select add actions | `resolveAddActions()` filter | `server/retrieve.ts` |
| 3 | model_1 generate asset_query | `generateAssetQuery()` | `server/retrieve.ts` |
| 3 | model_3 match | `matchAsset()` | `server/embed.ts`, `server/retrieve.ts` |
| 4 | human select + tool execute | widget Apply → `executeActions()` | `client/main.ts`, `client/scene.ts` |
| 5 | human select Regenerate, tool translate/extract, model_1 translate | `POST /api/regenerate` (no request text in prompt) | `server/actions.ts` |
| 6 | human select Undo, tool execute | `undoSuggestion()` — reverts only fields/objects this suggestion touched | `client/scene.ts` |
| 7 | human select + modify | click/ray select, TransformControls gizmo, inspector panel, delete | `client/editor.ts` |
| 8 | human select category, tool select previews, human select, tool execute | Library panel | `client/library.ts` |

## Open choices (defaults taken)

- Process 3 runs automatically on the server immediately after actions are generated (and regenerated), so Apply is instant.
- Developers' review of labels (P1 description) = an admin table showing thumbnails and labels.
- Regenerate on an applied suggestion first undoes its old effects; user then applies the new actions.
- Typed request field as a fallback when no microphone is available.
