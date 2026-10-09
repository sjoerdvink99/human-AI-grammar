# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Reading only the expressions, I take it to be a **voice-driven 3D scene builder**. You speak a request.
Then either
**(process 2)** a model draws candidate images of the object. You pick one, its background is removed, and a
second model turns the image into a 3D object that goes into the scene. Or
**(process 3)** you search a local 3D asset library, pick a thumbnail, and that asset goes into the scene.
In both cases you then rearrange the scene by hand.

Stack, since the directory is empty: Vite + React + TypeScript frontend, three.js for the 3D viewport, Express + tsx backend,
zod for validating model output. All model steps go through `callModel()` in `server/llm.ts`, which runs
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from its environment.

## Representations (inferred contents; I confirmed these myself as the default)

| id | type | contents | file |
|---|---|---|---|
| r1 | instruction audio | the spoken request (microphone stream) | `src/components/VoiceInput.tsx` |
| r2 | instruction language | transcript of the spoken request (`utterance`) | `src/state.ts` |
| r3 | artifact categorical | object category, one of a fixed set (furniture, plant, lighting, decoration, appliance, animal, vehicle, other) | `shared/types.ts` `CATEGORIES` |
| r4 | artifact spatial | the current 3D scene: placed objects with transforms | `shared/types.ts` `Scene` |
| r5 | instruction language | image-generation prompt composed from r2 + r3 (+ scene context) | `shared/tools.ts` `tool1Compose` |
| r6 | artifact visual* | candidate SVG images of the object | `server/models.ts` `model1Generate` |
| r7_1 | artifact visual | the chosen candidate | `src/state.ts` |
| r7_2 | artifact visual | the chosen candidate with its background removed and cropped | `src/lib/tool2Modify.ts` |
| r8 | artifact spatial | a generated 3D object (primitive parts, metres) | `server/models.ts` `model2Generate` |
| r9_1 / r14_1 | artifact spatial | scene with the new object composed in | `shared/tools.ts` `tool3Compose` |
| r9_2 / r14_2 | artifact spatial | scene after the user moves, rotates, scales or deletes objects | `src/components/SceneView.tsx` |
| r10 | instruction language | library search query composed from r2 + r3 | `shared/tools.ts` `tool1ComposeQuery` |
| r11 | artifact visual* | thumbnails of matching library assets | `server/library.ts` + `src/lib/thumbnails.ts` |
| r12 | artifact visual | the chosen thumbnail | `src/state.ts` |
| r13 | artifact spatial | the 3D model of the chosen library asset | `server/library.ts` `tool4Fetch` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | [tool_5 translate] r1→r2 | browser Web Speech API in `VoiceInput.tsx` (text fallback when unsupported) |
| 2 | [tool_1 compose] r2+r3+r4→r5 | `tool1Compose` (`shared/tools.ts`) |
| 2 | [model_1 generate]~ r5+r4→r6* | `POST /api/model1/generate` → `model1Generate` (4 parallel calls, SVG validated + sanitised) |
| 2 | [human select] r6*→r7_1 | candidate grid in `GeneratePanel.tsx` |
| 2 | [tool_2 modify] r7_1→r7_2 | `tool2Modify` (strips `#background`, crops to the object's bounding box) |
| 2 | [model_2 generate]~ r7_2+r4→r8 | `POST /api/model2/generate` → `model2Generate` (JSON schema + zod) |
| 2 | [tool_3 compose] r8+r4→r9_1 | `tool3Compose` (`shared/tools.ts`) |
| 2 | [human modify] r9_1→r9_2 | TransformControls / object list in `SceneView.tsx` |
| 3 | [tool_1 compose] r2+r3+r4→r10 | `tool1ComposeQuery` |
| 3 | [tool_4 execute] r10→r11* | `GET /api/library/search` → `tool4Search` + thumbnails rendered from the asset |
| 3 | [human select] r11*→r12 | thumbnail grid in `SearchPanel.tsx` |
| 3 | [tool_4 execute] r12→r13 | `GET /api/library/asset/:id` → `tool4Fetch` |
| 3 | [tool_3 compose] r13+r4→r14_1 | `tool3Compose` |
| 3 | [human modify] r14_1→r14_2 | `SceneView.tsx` |

## Open choices (default taken)

- Model provider: local Claude CLI (`claude -p`, model `sonnet` by default, override with `MODEL`).
- Image generation: Claude can't produce raster images, so model_1 draws SVG.
- Image→3D: model_2 returns a JSON model made of primitive shapes, which three.js renders.
- Speech: browser Web Speech API. No local speech-to-text engine is installed.
- Persistence: the scene is kept in localStorage, with an undo stack for human edits.
- Layout: control panel on the left, 3D viewport on the right.
- Processes 2 and 3 are two modes ("Generate new" / "Find in library") that share the transcript, the category and the scene.
- Images: none in the design.
