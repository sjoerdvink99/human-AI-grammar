# System X: speak objects into a VR scene

![Screenshot of the rebuilt app](screenshot.webp)

Say (or type) what you want, pick an environment, then either **generate** the object with AI
(text → images → pick one → remove the background → image-to-3D) or **search a 3D library**
(keywords → thumbnails → pick one → download). The object is placed in a three.js / WebXR scene where you
move, rotate and scale it (with a gizmo on desktop, or by grabbing it with a controller in VR).

## Run

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
npm test           # vitest (deterministic tools + output validators)
npm run build      # type-check + production bundle
npm start          # build, then serve dist/ and the API on :8787
```

Requirements:
- Node 20 or newer.
- The `claude` CLI installed and logged in. Every model step runs `claude -p --output-format json` with
  `CLAUDECODE` removed from the environment (`server/model.ts → callModel()`). Set `CLAUDE_MODEL` to choose a model.
- Optional: `SKETCHFAB_API_TOKEN` switches the library from the bundled catalog to Sketchfab (only `.glb` downloads are supported).
- Speech input uses the browser's Web Speech API (Chrome or Edge). Hold the 🎤 button, or hold Space.

## Design → code

The design is in `design.json`. Each identifier is a field in `state` (`src/main.ts`) or a type in `shared/types.ts`.

| Process | Step | Code |
| --- | --- | --- |
| 1 | `spoken_prompt_1 → [tool_5 translate] → prompt_1` | `src/speech.ts` `listen()` (Web Speech API), wired to the 🎤 button in `src/main.ts` |
| 2, 3 | `environment_1` (categorical) | environment chips → `SceneStore.setEnvironment()` (`src/scene.ts`), shown as sky and ground in `src/viewer.ts` |
| 2 | `[tool_1 compose] → augmented_prompt_1` | `composeAugmentedPrompt()` in `shared/compose.ts` |
| 2 | `[model_1 generate]~ → images_1*` | `POST /api/images` → `generateImages()` in `server/model.ts` (4 SVGs, validated by `sanitizeSvg()`) |
| 2 | `[human select] → image_1` | gallery card click → `selectImage()` in `src/main.ts` |
| 2 | `[tool_2 modify] → image_2` | `cutout()` in `src/main.ts` → `removeBackground()` in `shared/bgremove.ts` |
| 2 | `[model_2 generate]~ → generated_model_1` | `POST /api/model3d` → `imageTo3D()` in `server/model.ts` (validated by `validatePrimitiveModel()`) |
| 3 | `[tool_1 compose] → search_query_1` | `composeSearchQuery()` in `shared/compose.ts` |
| 3 | `[tool_4 execute] → thumbnails_1*` | `GET /api/search` → `search()` in `server/library.ts` (thumbnails from `shared/thumbnail.ts`) |
| 3 | `[human select] → thumbnail_1` | gallery card click → `selectThumbnail()` in `src/main.ts` |
| 3 | `[tool_4 execute] → retrieved_model_1` | `GET /api/library/:provider/:id` → `download()` in `server/library.ts` |
| 2, 3 | `[tool_3 compose] → genai_scene_1 / sketchfab_scene_1` | `composeIntoScene()` (`src/main.ts`) → `Viewer.placementFor()` + `SceneStore.addObject()` |
| 2, 3 | `[human modify] → genai_scene_2 / sketchfab_scene_2` | gizmo and VR grabbing in `src/viewer.ts` → `SceneStore.updateTransform()` / `remove()`. Undo restores earlier versions. |
