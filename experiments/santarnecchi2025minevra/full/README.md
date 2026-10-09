# System X — create and place 3D objects in VR by asking

![Screenshot of the rebuilt app](screenshot.webp)

A WebXR application (three.js) where you ask for an object by typing or speaking, then either
**generate** it (context-aware text → image → 3D) or **find** it in an online 3D model library,
and place, move, rotate, resize or delete it — on desktop or in a VR headset.

## Run

```bash
npm install
npm run dev          # http://localhost:5173  (Express API + Vite in one process)
npm run typecheck && npm test
npm run build && npm start   # production build
```

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in, internet access (Poly Haven API).
Optional env: `CLAUDE_MODEL`, `CLAUDE_MODEL_MODEL_1`, `CLAUDE_MODEL_MODEL_2`, `PORT`.

For a headset: open the page in the headset browser (WebXR needs HTTPS or localhost; e.g.
`adb reverse tcp:5173 tcp:5173` for a Quest) and press **Enter VR**. A floating panel with a
virtual keyboard, microphone, environment and mode buttons, and the candidate tiles appears to
your left.

## Design → code

The design is in [`design.json`](design.json). Every transformation maps to code:

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Voice prompt input | `[tool_5 translate]` spoken_prompt_1 → prompt_1 | `src/voice.ts` `translateSpeech()`, `Processes.toggleVoice()` |
| 2 Context-aware 3D object generation | `[tool_1 compose]` prompt_1 + environment_1 + vr_scene_1 → augmented_prompt_1 | `server/tool1_compose.ts` `composeAugmentedPrompt()` · `POST /api/genai/compose` |
| 2 | `[model_1 generate]~` → images_1* | `server/model1_images.ts` `generateImage()` (×4 in parallel) · `POST /api/genai/image` |
| 2 | `[human select]` → image_1 | candidate grid `src/ui.ts` / `src/vrPanel.ts` → `Processes.selectImage()` |
| 2 | `[tool_2 modify]` image_1 → image_2 | `server/tool2_removeBackground.ts` (+ `server/svg.ts`) · `POST /api/genai/remove-background` |
| 2 | `[model_2 generate]~` image_2 → generated_model_1 | `server/model2_imageTo3d.ts` `generateModel()` · `POST /api/genai/model`; built by `src/primitives.ts` |
| 2 | `[tool_3 compose]` → genai_scene_1 | `src/scene.ts` `Engine.composeIntoScene()` |
| 2 | `[human modify]` → genai_scene_2 | `src/manipulation.ts` `Manipulator` (gizmo / VR grab, resize, delete) |
| 3 Context-aware 3D asset retrieval | `[tool_1 compose]` → search_query_1 | `server/tool1_compose.ts` `composeSearchQuery()` · `POST /api/library/compose` |
| 3 | `[tool_4 execute]` → thumbnails_1* | `server/tool4_library.ts` `search()` · `POST /api/library/search`, `GET /api/library/thumbnail/:id` |
| 3 | `[human select]` → thumbnail_1 | thumbnail grid → `Processes.selectThumbnail()` |
| 3 | `[tool_4 execute]` → retrieved_model_1 | `server/tool4_library.ts` `download()` · `POST /api/library/download` |
| 3 | `[tool_3 compose]` → sketchfab_scene_1 | `src/scene.ts` `objectFromRetrieved()` + `composeIntoScene()` |
| 3 | `[human modify]` → sketchfab_scene_2 | `src/manipulation.ts` |

All model calls go through `callModel()` in `server/model.ts` (Claude Code CLI); swap the provider there.
Application state is in `src/state.ts`; the process orchestration in `src/processes.ts`.
