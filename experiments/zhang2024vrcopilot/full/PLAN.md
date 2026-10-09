# PLAN — System X (browser-based "VR" interior design)

The design describes a VR application. It is built here as a desktop web app: a three.js 3D room
seen through an orbit camera stands in for the headset, and mouse pointing / dragging stands in for
VR controller pointing / grabbing. Workspaces are shown as miniature top-down thumbnails.

## Stack (repository was empty)

- Frontend: Vite + TypeScript + three.js (no UI framework; small DOM panels).
- Backend: Node + Express (TypeScript via `tsx`), zod for validating model output.
- Model provider: one function `callModel()` in `server/llm.ts` that runs `claude -p --output-format json`
  (with `CLAUDECODE` removed from the env, `--json-schema` for structured output).
- Speech: model_1 (speech-to-text) and model_4 (text-to-speech) cannot be done by the Claude CLI.
  They are the browser Web Speech API, behind `transcribe()` and `speak()` in `web/src/speech.ts`
  (swappable). A typed fallback is offered when the browser has no speech recognition.
- Persistence: workspaces kept in memory and mirrored to `localStorage`.

## Representations

| id | type in code | contents | file |
| --- | --- | --- | --- |
| manual_layout / room / automatic_layout / scaffolded_layout | `Workspace.furniture: FurnitureItem[]` + `Workspace.room: RoomSpec` | room shell + placed 3D furniture | shared/types.ts, web/src/state.ts |
| object_speech, room_speech, wireframe_speech, type_speech | microphone audio, consumed by `transcribe()` | spoken request | web/src/speech.ts |
| location | `Vec2 {x,z}` floor point + marker | pointed spot | web/src/scene.ts |
| object_command, room_command, wireframe_command, type_text | `string` | transcript | web/src/processes.ts |
| object_request | `ObjectRequest {category, style, color, material, size_hint, raw}` | parsed attributes | shared/types.ts |
| object_candidates | `FurnitureSpec[3]` | three suggested items for the spot | shared/types.ts |
| furniture_options | 3 rendered thumbnails | visual previews | web/src/furniture.ts |
| furniture_choice / catalog_choice | `FurnitureSpec` | chosen item | web/src/processes.ts |
| furniture_catalog | `CATALOG: FurnitureSpec[]` | catalog of procedural models | web/src/catalog.ts |
| room_request | `RoomRequest {room_type, style, palette, must_include[], object_count}` | parsed room params | shared/types.ts |
| furniture_attributes | `FurnitureAttr[]` | category, position, size, rotation, style, color | shared/types.ts |
| wireframe_request | `WireframeRequest {room_type, must_include[], object_count}` | parsed layout params | shared/types.ts |
| wireframe_attributes | `WireframeAttr[]` | type + position + size + rotation | shared/types.ts |
| generated_wireframes / drawn_wireframe / wireframes | `Wireframe {id,x,z,w,d,rot}` | labeled floor rectangles | shared/types.ts |
| generated_types / drawn_type / wireframe_types | `Wireframe.type: Category` | fixed-set label | shared/types.ts |
| drawn_area | `Vec2[]` stroke | freehand floor drawing | web/src/scene.ts |
| type_request | `{type: Category}` | parsed type | shared/types.ts |
| conversion_request | `'to_furniture' | 'to_wireframes'` | buttons | web/src/main.ts |
| furniture_constraints | `FurnitureConstraint[]` | type, position, size to fit | shared/types.ts |
| confirmation_text / confirmation_audio | `string` / speechSynthesis utterance | acknowledgment | web/src/processes.ts |
| workspaces / active_workspace / copied_furniture | `Workspace[]`, `activeId`, `FurnitureItem[]` clipboard | variants | web/src/state.ts |

Furniture categories are a fixed set (`CATEGORIES` in shared/types.ts); every model output is validated
against it and clamped to the room bounds on the server.

## Transformations

| process | step | function | file |
| --- | --- | --- | --- |
| 1 | human specify (speak + point) | `voicePointRequest()` | web/src/processes.ts |
| 1,3,4,5 | model_1 translate | `transcribe()` | web/src/speech.ts |
| 1 | model_2 extract | `extractObjectRequest()` → POST /api/object-request | server/models.ts |
| 1 | model_3 generate~ | `generateObjectCandidates()` → POST /api/object-candidates | server/models.ts |
| 1 | tool translate | `renderThumbnail()` (3 options) | web/src/furniture.ts |
| 1 | human select | option cards | web/src/main.ts |
| 1,2 | tool compose / human compose | `placeFurniture()` | web/src/processes.ts |
| 2 | human select (catalog) / human compose (position) | catalog panel + ghost placement | web/src/main.ts, scene.ts |
| 3 | model_2 extract | `extractRoomRequest()` | server/models.ts |
| 3 | model_3 generate~ | `generateRoomFurniture()` | server/models.ts |
| 3,6 | tool translate | `scene.render(workspace)` | web/src/scene.ts |
| 3,6 | human modify | drag / rotate / delete objects | web/src/scene.ts |
| 4 | model_2 extract | `extractWireframeRequest()` | server/models.ts |
| 4 | model_3 generate~ | `generateWireframeLayout()` | server/models.ts |
| 4 | tool translate | `toWireframes()` | web/src/processes.ts |
| 5 | human specify (draw + say) | draw tool + `transcribe()` | scene.ts, processes.ts |
| 5 | model_2 extract | `extractTypeRequest()` | server/models.ts |
| 5 | tool translate | `normalizeStroke()` (oriented bounding rectangle) | web/src/geometry.ts |
| 5 | tool compose | `addWireframe()` | web/src/processes.ts |
| 5 | human modify | move / resize / rotate rectangles | web/src/scene.ts |
| 6 | human specify | "Convert to furniture" / "Back to wireframes" | web/src/main.ts |
| 6 | tool compose | `toConstraints()` | web/src/processes.ts |
| 6 | model_3 generate~ | `generateFromConstraints()` | server/models.ts |
| 6 | tool translate (back) | restore stored wireframes | web/src/processes.ts |
| 7 | tool translate | `confirmationText()` | web/src/processes.ts |
| 7 | model_4 translate | `speak()` | web/src/speech.ts |
| 8 | human select ×2, human compose | workspace strip, shift-click multi-select, copy / paste | web/src/main.ts, state.ts |

## Open choices (defaults taken)

- Provider: Claude CLI; model_2 uses `haiku`, model_3 uses `sonnet` (env-overridable).
- Layout: 3D view centre, left tool panel with mode tabs (Furnish / Auto room / Wireframe), top workspace strip, right pipeline log.
- Furniture assets: procedural three.js meshes per category, parametrized by size, colour, style.
- Persistence: localStorage.
