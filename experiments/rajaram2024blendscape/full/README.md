# Shared Meeting Environments ("System X")

![Screenshot of the rebuilt app](screenshot.webp)

Video-meeting participants build a shared generated room together. Live people are cut out of their feeds and composited into the scene. The room can be steered with prompts, an uploaded photo, restyling, region edits, and participant placement, and earlier rooms can be restored from history. This is built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install          # also downloads the MediaPipe person-segmentation model into client/public/models
npm run build && npm start      # http://localhost:8787
# or, for development: npm run dev   (Vite on :5173, API/WebSocket on :8787)
```

Requirements: Node 20+, and the `claude` CLI installed and logged in. Every model step calls
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. `CLAUDE_MODEL` selects the model (default `sonnet`).

Open the page in several tabs or browsers to get several participants. Each participant can join with a webcam, or with an image or video file. A single tab can also add several file-based participants.

Checks: `npm run typecheck`, `npm test` (geometry and model-output validation), and `node scripts/e2e.mjs <portrait.jpg>`. The e2e script needs a running server. It walks through all seven processes in headless Chromium against the real model. Set `CHROME_PATH` if Playwright's bundled browser is missing.

## How the design maps to code

The model provider boundary is `callModel()` in `server/model.ts`. Every model operation has one prompt function in `server/prompts.ts` and one endpoint in `server/index.ts`.

Image models cannot be reproduced with a text model, so the "diffusion" models (model_2, model_3, model_4) output **SVG**. The browser rasterizes it and blends it with the real pixels using feathered masks (`client/src/imaging.ts`).

| Process | Step | Code |
| --- | --- | --- |
| 1 Prepare Video Sources | tool_1 extract | `client/src/media/segmenter.ts` (`personMask`, `cutout`, `holedBackground`), loop in `joinAsParticipant` (`client/src/processes/p1_prepare.ts`) |
| | model_2 modify~ | `inpaintVideoBackground` → `POST /api/inpaint-background` → `prompts.inpaintBackground` |
| 2 Generate Blended Environment | human specify | `GeneratePanel` (`client/src/components/Panels.tsx`) + dragging on `Stage` |
| | tool_1 translate | `buildMaskedBackgrounds` (`p2_blended.ts`) |
| | model_1 expand~ | `POST /api/expand` → `prompts.expand` |
| | tool_1 compose | `composePrompt` (`processes/common.ts`) |
| | model_2 generate~ | `POST /api/generate-environment` → `prompts.inpaintEnvironment`, then `blendPreserved` |
| | model_5 extract | `extractForeground` → `POST /api/segment` → `prompts.segment` |
| | tool_1 compose (scene) | `drawScene` (`client/src/render.ts`) in the `Stage` render loop, `commitScene` |
| | tool_1 compose (history) | `saveToHistory` + `sceneThumbnail` |
| 3 Environment from Image Prior | human specify | `PriorPanel` |
| | model_1 expand~ / tool_1 compose | as in process 2 |
| | model_3 modify~ | `generateFromImagePrior` → `POST /api/restyle` → `prompts.restyle` |
| | model_5 extract / tool_1 compose | `extractForeground`, `commitScene` |
| 4 Restyle Existing Environment | human specify (repeatable: "Restyle again") | `RestylePanel` (keeps every round) |
| | model_1 expand~ → tool_1 compose → model_3 modify~ → model_5 extract → tool_1 compose | `restyleEnvironment` (`p3_to_p7.ts`) |
| 5 Edit Scene Region | human select | rectangle drag on `Stage` in region mode |
| | human specify | `EditPanel` |
| | model_4 modify~ | `editSceneRegion` → `POST /api/edit-region` → `prompts.editRegion`, then `pastePatch` |
| | model_5 extract / tool_1 compose | `extractForeground`, `commitScene` |
| 6 Adjust Participant Placement | human modify | drag / scroll-to-scale on `Stage`, scale sliders in `LayoutPanel` |
| | tool_1 modify | `adjustPlacement` → `seatBehind` / `autoLayout` (`shared/geometry.ts`) |
| | tool_1 compose | `Stage` render loop |
| 7 Restore Previous Environment | human select | `HistoryPanel` |
| | tool_1 extract + compose | `restoreDesign` (`p3_to_p7.ts`) |

Shared state (participants, backgrounds, environment, foreground layers, layout, history) lives on the server in `server/index.ts`. The server syncs it to every tab over `/ws`. Live person cutouts are streamed as WebP frames over the same socket.
