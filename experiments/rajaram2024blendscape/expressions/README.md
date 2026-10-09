# System X — blended video-meeting spaces

![Screenshot of the rebuilt app](screenshot.webp)

Built from the Human-AI grammar design in [`design.json`](design.json). Participants' video
feeds are cut into person and background; a model blends the backgrounds into one shared
environment that suits the meeting; people are composited into it with foreground objects
(tables, counters…) layered in front of them. The environment can be restyled, edited by
region, rearranged, saved and recalled, or started from an uploaded image.

## Run

```bash
npm install          # also copies the MediaPipe wasm into public/mediapipe
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) logged in. Every model step calls
`claude -p --output-format json` (with `CLAUDECODE` removed from the environment). Set
`CLAUDE_MODEL` to change the model (default `sonnet`). Generation steps take 30–120 s each.

Participants: there is no networking; add your camera, a video/image file, or built-in animated
demo participants in the **Join** tab.

Checks: `npm run typecheck`, `npm test`, and with the app running, `node scripts/walkthrough.mjs`
(drives all seven processes in headless Chromium and writes screenshots to `walkthrough/`).

## Image model

Claude cannot output pixels, so every image-model step (model_2, model_3, model_4) asks Claude
for an **SVG** that the browser rasterises. Inpainting semantics (keep pixels outside the mask)
are applied client-side (`fillHole`, `pasteRegion`). To use a diffusion model instead, replace the
SVG prompts in `server/prompts.ts`/`callModel` in `server/model.ts` and return a PNG.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `video_feeds_1*` | `src/feeds.ts` (`webcamFeed`, `fileFeed`, `demoFeed`) |
| 1 | `[tool_1 extract]` → participants_1*, video_backgrounds_1* | `src/segmentation.ts` `ParticipantExtractor` (live cut-outs), `.captureBackgrounds()` |
| 1 | `[model_2 modify]~` → video_backgrounds_2* | `src/processes.ts` `p1FillBackgrounds` → `server/prompts.ts` `fillBackground` |
| 2 | `[human specify]` activity, theme, composition_settings, video_layout | `src/App.tsx` Blend tab + layout drag in `src/SceneCanvas.tsx` |
| 2 | `[tool_1 translate]` → masked_backgrounds_1* | `src/tools.ts` `maskBackgrounds` |
| 2 | `[model_1 expand]~` → prompt_details_1 | `server/prompts.ts` `expandPrompt` (kind `blend`) |
| 2 | `[tool_1 compose]` → generation_prompt_1 | `src/tools.ts` `composePrompt` |
| 2 | `[model_2 generate]~` → blended_environment_1 | `server/prompts.ts` `generateEnvironment` + `src/tools.ts` `overlayBackgrounds` |
| 2–5 | `[model_5 extract]` → foreground_objects* | `server/prompts.ts` `extractForeground` + `src/tools.ts` `cutObjects` |
| 2–6 | `[tool_1 compose]` → *_scene | `src/tools.ts` `composeScene`, drawn every frame by `src/SceneCanvas.tsx` |
| 2 | `[tool_1 compose]` → scene_history_1* | `server/history.ts` `saveDesign` (`POST /api/history`) |
| 3 | `[human specify]`, `[model_1 expand]~`, `[tool_1 compose]` → image_prompt_1 | Upload tab, `p3Upload` |
| 3 | `[model_3 modify]~` → uploaded_environment_2 | `server/prompts.ts` `modifyImage` |
| 4 | `[human specify]` restyle_instruction/settings, `[model_1 expand]~`, `[tool_1 compose]` → restyle_prompt_1, `[model_3 modify]~` | Restyle tab, `p4Restyle` |
| 5 | `[human select]` edit_region_1 | region drag in `SceneCanvas` (mode `region`) |
| 5 | `[human specify]` edit_instruction_1, `[model_4 modify]~` | Edit tab, `p5EditRegion` → `server/prompts.ts` `inpaintRegion` + `pasteRegion` |
| 6 | `[human modify]` → video_layout_2 | drag/resize in `SceneCanvas` (mode `layout`) |
| 6 | `[tool_1 modify]` → video_layout_3 | `src/tools.ts` `constrainLayout` |
| 7 | `[human select]` → saved_design_1 | History tab gallery |
| 7 | `[tool_1 extract]` → recalled_environment_1 + recalled_layout_1, `[tool_1 compose]` | `p7Recall` |

All model calls go through one function: `callModel` in `server/model.ts`.
The UI's "Process trace" lists each step as it runs, using the design's operation and identifiers.
