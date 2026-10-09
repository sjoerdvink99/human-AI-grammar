# PLAN — System X (speech-driven VR scene builder)

The design has no goal, description or representation descriptions, so I infer them from the
identifiers: a person speaks a request (`spoken_prompt`), it becomes text (`prompt`), and together with
a chosen environment (`environment`) it adds a 3D object to a shared VR scene (`vr_scene`). There are two ways to get it:
**Generate** (text → images → pick one → remove the background → image-to-3D → place it) and
**Retrieve** (text → search a 3D model library → pick a thumbnail → download → place it). In both, the
person then moves, rotates and scales the object in the scene.

## Stack (empty repo → proposed minimal stack; my default, taken without confirmation)

- Frontend: Vite + TypeScript (no framework) + three.js (WebXR `VRButton`, `OrbitControls`, `TransformControls`).
- Backend: Node + Express in TypeScript (run with `tsx`). The only model provider is `callModel()` in
  `server/model.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Tests: vitest for the deterministic tools and the output validators.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| spoken_prompt | `Blob` / live mic stream | the user's speech | `src/speech.ts` |
| prompt | `string` | text request for one object ("a red wooden chair") | `src/main.ts` state |
| environment | `Environment` enum (forest, beach, desert, city, snow, space, room) | the scene's setting; also sets sky and ground | `shared/types.ts` |
| vr_scene | `SceneDoc` {environment, objects[]: {id, name, source, model, position, rotation, scale}} | the scene being built, shared by both processes, with version history | `shared/types.ts`, `src/scene.ts` |
| augmented_prompt | `string` | the image prompt made from prompt + environment + style constraints | `shared/compose.ts` |
| images (*) | `GeneratedImage[]` {id, svg, caption} | 4 candidate images (SVG, since the CLI model can't output raster images) | `server/model.ts` |
| image_1 / image_2 | data URL | the chosen image / the same image as a PNG with the background removed | `src/bgremove.ts` |
| generated_model | `PrimitiveModel` {name, parts[]: {shape, position, rotation, scale, color}} | a validated 3D model built from primitives | `shared/model3d.ts` |
| search_query | `string` | keywords for the library | `shared/compose.ts` |
| thumbnails (*) | `LibraryHit[]` {id, name, thumbnail} | search results | `server/library.ts` |
| thumbnail | `LibraryHit` | the result the user picked | `src/main.ts` |
| retrieved_model | `PrimitiveModel` (local library) or glTF URL (Sketchfab) | the downloaded asset | `server/library.ts` |
| genai_scene / sketchfab_scene | `SceneDoc` | the vr_scene with the new object added, before (\_1) and after (\_2) the user's edits | `src/scene.ts` |

## Transformations

| process | actor op | implementation | file |
| --- | --- | --- | --- |
| 1 | tool_5 translate | Web Speech API speech-to-text (push to talk); you can also type the prompt | `src/speech.ts` |
| 2,3 | tool_1 compose | `composeAugmentedPrompt()` / `composeSearchQuery()` | `shared/compose.ts` |
| 2 | model_1 generate~ | `POST /api/images` → `generateImages()` (claude, one prompt, validates SVGs) | `server/model.ts` |
| 2,3 | human select | click a card in the candidate gallery | `src/main.ts` |
| 2 | tool_2 modify | flood-fill background removal from the image's edges into a transparent PNG | `src/bgremove.ts` |
| 2 | model_2 generate~ | `POST /api/model3d` → `imageTo3D()` (claude reads the PNG, returns primitive JSON, validated) | `server/model.ts` |
| 2,3 | tool_3 compose | `addObject()` places the model in front of the viewer, normalized to size | `src/scene.ts` |
| 2,3 | human modify | TransformControls gizmo (move/rotate/scale/delete) on desktop; grab with the controller in VR | `src/viewer.ts` |
| 3 | tool_4 execute (search) | `GET /api/search?q=` → local library (default) or Sketchfab if `SKETCHFAB_API_TOKEN` is set | `server/library.ts` |
| 3 | tool_4 execute (download) | `GET /api/library/:id` | `server/library.ts` |

## Images

None in the design.

## Open choices (defaults taken)

- Model provider: the Claude Code CLI behind `callModel()`.
- Image generation: SVG output, because no image model is available.
- Image-to-3D: the model returns a JSON model made of primitives (box, sphere, cylinder, cone, torus), rendered with three.js.
- 3D library: a bundled local catalog of procedural models; Sketchfab adapter only when a token is set.
- Persistence: localStorage for the scene, plus JSON export and import.
- Layout: a left control panel and a large 3D viewport on the right with an "Enter VR" button.
