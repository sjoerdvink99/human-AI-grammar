# Diaolou Studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app for the diaolou (fortified watchtowers) of Kaiping, Guangdong. It is built from the Human-AI grammar design in `design.json`.

- **Explore & Ask**: browse a topic tree. Each topic shows its heritage text and an illustrated historical scene, and a model writes a guide's narration. A side panel answers questions using only the heritage knowledge.
- **Create a scene**: pick scene settings and write an idea. The model then turns the idea into descriptions, a draft prompt, and an authenticity-checked prompt. You can edit and re-check the prompt, then confirm. An illustrator model paints SVG scenes around the fixed diaolou drawing. You can revise the idea and run new rounds, and earlier rounds are kept.
- **Gallery**: images you saved.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
npm test             # unit tests (deterministic steps)
npm run typecheck
```

Model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`) with `CLAUDECODE` removed from the environment. All of them go through `callModel()` in `server/llm.ts`, so you can swap the provider in that one function. Set `MODEL_1` and `MODEL_2` to choose models (both default to `sonnet`). Set `CLAUDE_BIN` to point at a different `claude` binary.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `[human select]` → `section_1` | `TreeView` / scene thumbnails in `client/Explore.tsx` |
| 1 | `[tool_1 select]` → `section_content_1 + historical_scene_1` | `tool1SelectSection()` in `server/pipeline.ts`, `POST /api/section/select` |
| 1 | `[model_1 generate]~` → `narration_1` | `model1Narrate()`, `POST /api/section/narrate`; "Narrate again" button |
| 2 | `[human specify]` → `question_1` | `client/Ask.tsx` |
| 2 | `[model_1 generate]~` → `answer_1` | `model1Answer()`, `POST /api/ask` |
| 3 | `[human select]` → `scene_settings_1` | setting chips in `client/Create.tsx` |
| 3 | `[human specify]` → `idea_1` | idea textarea in `client/Create.tsx` |
| 3 | `[model_1 match]` → `category_descriptions_1*` | `model1Match()`, `POST /api/create/match` |
| 3 | `[model_1 expand]~` → `draft_prompt_1` | `model1Expand()`, `POST /api/create/expand` |
| 3 | `[model_1 modify]~` → `prompt_1` | `model1Modify()` (+ `findViolations()` in `shared/rules.ts`), `POST /api/create/modify` |
| 3 | `[human select]` → `confirmation_1` | "Confirm & render" button |
| 3 | `[tool_2 compose]` → `synthesis_request_1` | `tool2Compose()`, `POST /api/create/compose` |
| 3 | `[model_2 modify]~` → `images_1*` | `model2Modify()` + `composeImageSvg()` (`shared/compose.ts`), `POST /api/create/render` |
| 3 | `[human modify]` → back to `idea_1` (loop) | "↺ Revise idea", Rounds sidebar |
| 4 | `[human modify]` → `prompt_2` | editable prompt textarea in `client/Create.tsx` |
| 4 | `[model_1 modify]~` → `prompt_1` (loop) | "Re-check my edit" → `model1Modify()`; earlier versions listed |
| 5 | `[human select]` → `saved_image_1` | "Save to gallery" → `POST /api/gallery` (`data/gallery.json`), `client/Gallery.tsx` |

Initial representations: `heritage_knowledge_1` and `heritage_taxonomy_1` are in `shared/heritage.ts`, `historical_scenes_1` in `shared/scenes.ts`, `authenticity_rules_1` in `shared/rules.ts`, and `diaolou_rendering_1` in `shared/diaolou.ts`.
