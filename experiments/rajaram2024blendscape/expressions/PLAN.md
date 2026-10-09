# PLAN — System X (blended video-meeting environments)

The design has no goal, descriptions, representations, references, or images. Reading the
expressions: participants' video feeds are segmented into person cut-outs and backgrounds;
a model generates a shared "blended" environment from the backgrounds, a meeting activity and
theme; participants are composited into that environment with foreground objects layered on top.
The environment can then be restyled, locally edited, re-laid-out, saved and recalled, or replaced
by an uploaded image. I'll build it as one single-page app with a live scene canvas and a side
panel with one tab per process.

## Stack (default taken, repository was empty)
- Frontend: Vite + React + TypeScript, plain CSS. All image work on HTML canvas.
- Backend: Node + Express (TypeScript via `tsx`). Only job: call the model, persist history.
- Model provider: one function `callModel()` in `server/model.ts` that shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed. Images are passed by writing PNGs to
  a temp dir and allowing the CLI's `Read` tool on that dir.
- Image-producing model steps: Claude cannot emit pixels, so every image-model step asks Claude for
  an **SVG** that the browser rasterises. One `imageModel` module wraps this so a diffusion API can
  replace it.
- Segmentation (`tool_1 extract` in P1): MediaPipe `ImageSegmenter` (selfie segmenter) in the browser.
- Persistence: scene history saved to `data/history.json` + PNGs on the server.

## Representations
| id | type | contents | file |
|---|---|---|---|
| video_feeds | `Feed[]` | live sources: webcam, uploaded video/image, built-in demo participants | `src/feeds.ts` |
| participants | `Participant[]` | per feed: live person cut-out canvas (RGBA, updated every frame) | `src/segmentation.ts` |
| video_backgrounds (_1,_2) | `Background[]` | still of each feed with person removed (_1 has hole), _2 hole filled by model_2 | `src/state.ts` |
| meeting_activity | string | e.g. "brainstorm", "team lunch" | `src/panels/BlendPanel.tsx` |
| meeting_theme | string | e.g. "cozy cabin in the woods" | same |
| composition_settings | `{ preserveBackgrounds: 0..1, feather: px, style: string, strength: 0..1 }` | `src/types.ts` |
| video_layout (_1.._3) | `Slot[]` `{participantId,x,y,w,h}` normalised 0..1 | `src/types.ts` |
| masked_backgrounds | `Background[]` | backgrounds placed in layout slots with feathered masks, on a 1280x720 canvas | `src/tools.ts` |
| prompt_details (_1.._3) | `{setting, objects[], lighting, colors, style, mood}` (validated JSON) | `server/prompts.ts` |
| generation_prompt / image_prompt / restyle_prompt | string | composed from prompt_details | `src/tools.ts` |
| blended_environment (_1.._3), uploaded_environment (_1,_2) | PNG data URL | `src/state.ts` |
| foreground_objects, prior_foreground_objects | `FgObject[]` `{label, polygon, image}` | `src/tools.ts` |
| blended_scene, uploaded_scene, recalled_scene | live composited canvas | `src/SceneCanvas.tsx` |
| scene_history | `SavedDesign[]` `{id, createdAt, activity, theme, prompt, environment, layout, foregroundObjects}` | `server/history.ts` |
| restyle_instruction / restyle_settings | string / `{strength, keepLayout}` | `src/panels/RestylePanel.tsx` |
| edit_region / edit_instruction | rect on scene / string | `src/panels/EditPanel.tsx` |
| saved_design, recalled_environment, recalled_layout | record / PNG / Slot[] | `src/panels/HistoryPanel.tsx` |

## Transformations
| P | step | implementation |
|---|---|---|
| 1 | tool_1 extract | `segmentFeeds()` MediaPipe person masks → participants + backgrounds with hole |
| 1 | model_2 modify ~ | `imageModel.fillBackground()` — Claude sees background with hole, returns SVG of the clean background |
| 2 | human specify | Blend tab form: activity, theme, settings, layout presets + drag |
| 2 | tool_1 translate | `maskBackgrounds()` |
| 2 | model_1 expand ~ | `POST /api/expand` (activity, theme → prompt_details) |
| 2 | tool_1 compose | `composePrompt()` |
| 2 | model_2 generate ~ | `imageModel.generate()` (masked backgrounds image + prompt → SVG environment) |
| 2,3,4,5 | model_5 extract | `POST /api/foreground` Claude vision returns labelled polygons; `cutObjects()` crops them |
| 2.. | tool_1 compose | `SceneCanvas` render: environment → participants by layout → foreground objects |
| 2 | tool_1 compose (history) | `POST /api/history` |
| 3 | human specify, model_1 expand, compose, model_3 modify, model_5, compose | Upload tab |
| 4 | specify, expand, compose, model_3 modify, model_5, compose | Restyle tab |
| 5 | human select (drag rect on scene), specify, model_4 modify (region inpaint) | Edit tab |
| 6 | human modify (drag/resize participants), tool_1 modify (`constrainLayout`: clamp, depth-scale, avoid overlap), compose | Layout mode on scene |
| 7 | human select history card, tool_1 extract (load env + layout), compose | History tab |

## Open choices (defaults taken)
- Multi-party conferencing: no networking; all feeds are local (webcam + uploaded files + demo participants).
- Model: `sonnet` by default for all calls (env `CLAUDE_MODEL`), configurable.
- Layout: scene canvas left (16:9), process tabs right.
