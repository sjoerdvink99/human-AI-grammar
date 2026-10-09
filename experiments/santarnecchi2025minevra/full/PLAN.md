# PLAN — System X (VR object creation from natural language)

Design: `design.json` (3 processes, no references, no images). Repository was empty, so the plan
proposes a minimal stack and (per the experiment instructions) takes the recommended defaults
without waiting for confirmation.

## Stack (recommended default, taken)

- **Frontend:** Vite + TypeScript (no UI framework) + three.js with WebXR (`VRButton`), so the
  same scene runs in a desktop browser (mouse + gizmo) and in a VR headset (controllers).
- **Backend:** Node 20 + Express (TypeScript via `tsx`), Vite in middleware mode → one process,
  one port (`npm run dev`, http://localhost:5173).
- **Models:** every model step goes through one function `callModel()` in
  `server/model.ts`, which spawns `claude -p --output-format json` (CLAUDECODE removed from env,
  `--tools ""`, `--json-schema` for structured output). Swapping provider = replace that function.
- **Online 3D library (tool_4):** Poly Haven public API (CC0, no key needed), proxied and cached by
  the server. The design names the outcome `sketchfab_scene`; Sketchfab needs an OAuth token for
  downloads, which this run does not have, so Poly Haven sits behind the same `tool_4` interface.
- **Validation:** zod schemas for every model output and request body.
- **Persistence:** none beyond the browser session (scene can be exported as JSON); downloaded
  library assets are cached on disk in `.cache/`.

### Substitutions forced by the "Claude CLI only" constraint

- `model_1` (text-to-image diffusion) → Claude produces **SVG illustrations**; four calls run in
  parallel with different variation hints so four candidates arrive independently.
- `model_2` (image-to-3D reconstruction) → Claude receives the background-removed SVG and returns
  a **primitive-based 3D model** (boxes, spheres, cylinders, cones, tori, capsules with colours,
  transforms and a real-world height), validated with zod and built into a three.js group.
- `tool_2` (background removal) → deterministic SVG processing: drops the `<g id="background">`
  layer the image prompt requests, plus any rect/path that covers the full canvas.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| spoken_prompt | `MediaStream` audio / browser `SpeechRecognition` session | the user's spoken object request | `src/voice.ts` |
| prompt | `string` | text request for an object (text field = virtual keyboard) | `src/main.ts` (`state.prompt`) |
| environment | `EnvironmentId` (`living_room \| office \| forest \| beach \| space_station \| medieval_castle`) | type of virtual environment | `shared/types.ts`, `src/environments.ts` |
| vr_scene | `THREE.Scene` + `SceneObject[]` registry | current 3D scene | `src/scene.ts` |
| augmented_prompt | `string` | request enriched with environment context | `server/tool1_compose.ts` |
| images | `CandidateImage[]` (4 × `{id, svg}`) | four candidate images | `server/model1_images.ts`, UI `src/ui.ts` |
| image | `CandidateImage` (`image_1` original, `image_2` bg removed) | chosen candidate | `server/tool2_removeBackground.ts` |
| generated_model | `PrimitiveModel` `{name, heightMeters, parts[]}` | 3D model from image | `server/model2_imageTo3d.ts`, `src/primitives.ts` |
| genai_scene | `SceneObject` (origin `genai`) in `vr_scene` | scene with generated object | `src/scene.ts` |
| search_query | `{text, terms[], boosts[]}` | context-aware library query | `server/tool1_compose.ts` |
| thumbnails | `LibraryHit[]` (4 × `{id, name, thumbnailUrl}`) | previews of four matching assets | `server/tool4_library.ts` |
| thumbnail | `LibraryHit` | chosen preview | UI |
| retrieved_model | glTF (downloaded + cached) | downloaded existing model | `server/tool4_library.ts`, `src/scene.ts` |
| sketchfab_scene | `SceneObject` (origin `library`) in `vr_scene` | scene with retrieved object | `src/scene.ts` |

## Transformations

| process | step | actor/op | implementation |
| --- | --- | --- | --- |
| 1 Voice | spoken_prompt → prompt | tool_5 translate | `src/voice.ts` `translateSpeech()` (Web Speech API) |
| 2 GenAI | prompt+environment+vr_scene → augmented_prompt | tool_1 compose | `server/tool1_compose.ts` `composeAugmentedPrompt()`, `POST /api/genai/compose` |
| 2 | augmented_prompt → images* | model_1 generate~ | `server/model1_images.ts` `generateImage()`, `POST /api/genai/image` ×4 |
| 2 | images* → image_1 | human select | candidate grid in `src/ui.ts` |
| 2 | image_1 → image_2 | tool_2 modify | `server/tool2_removeBackground.ts`, `POST /api/genai/remove-background` |
| 2 | image_2 → generated_model | model_2 generate~ | `server/model2_imageTo3d.ts`, `POST /api/genai/model` |
| 2 | generated_model+vr_scene → genai_scene_1 | tool_3 compose | `src/scene.ts` `composeIntoScene()` |
| 2 | genai_scene_1 → genai_scene_2 | human modify | `src/manipulation.ts` (gizmo / VR grab, rotate, scale, delete) |
| 3 Library | prompt+environment+vr_scene → search_query | tool_1 compose | `server/tool1_compose.ts` `composeSearchQuery()`, `POST /api/library/compose` |
| 3 | search_query → thumbnails* | tool_4 execute | `server/tool4_library.ts` `search()`, `POST /api/library/search` |
| 3 | thumbnails* → thumbnail | human select | thumbnail grid in `src/ui.ts` |
| 3 | thumbnail → retrieved_model | tool_4 execute | `tool4_library.ts` `download()`, `POST /api/library/download` |
| 3 | retrieved_model+vr_scene → sketchfab_scene_1 | tool_3 compose | `src/scene.ts` `composeIntoScene()` |
| 3 | sketchfab_scene_1 → sketchfab_scene_2 | human modify | `src/manipulation.ts` |

## Images
The design lists no images; layout is my own choice (see NOTES.md).

## Open choices and defaults taken
- Provider: Claude Code CLI (required by experiment). Model: CLI default, override with `CLAUDE_MODEL`.
- Layout: full-window 3D view + left control panel (desktop); in VR, a floating in-world panel
  shows the same prompt/mode/candidate state as a texture and the controllers manipulate objects.
- Environment set: six presets (fixed categorical list), chosen with buttons.
- Loops: "run again with another prompt" = the prompt field stays live after placement; each run
  appends a new object, earlier objects remain.
