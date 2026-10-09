# System X — mobile context-aware image co-creation assistant

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 7 processes). A phone-sized chat app where language-model agents
suggest painting themes from your context (time, location, weather, screen content, facial expression, music),
develop them into image ideas, generate and edit images, give creative advice, adapt uploaded photos, and learn
your preferences across conversations.

## Run

Requires Node 20+ and a logged-in `claude` CLI on `PATH`.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # serves dist/ and the API on :8787
```

Env: `CLAUDE_MODEL` (default `sonnet`), `CLAUDE_BIN` (default `claude`), `PORT`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Model provider

Every model step goes through `callModel()` in `server/llm.ts`, which runs `claude -p --output-format json`
with `CLAUDECODE` removed from the environment. Structured outputs are validated with zod (`callModelJson`, one retry).
The image models (model_6 diffusion, model_7 editing) are realised by the same LLM painting **SVG**
(`server/imageModels.ts`); replace `generateImage` / `editImage` / `editPhoto` to plug in a real diffusion backend.

## Design → code

| Process | Transformation | Endpoint | Implementation |
|---|---|---|---|
| 1 | `[tool_1 extract]` request → context | `POST /api/context/extract` | `client/src/sensors.ts` `readSensors` + `server/contextTool.ts` `extractContext` |
| 1 | `[model_1 assign]` → standard_vector, vice_vector | `/api/context/assign` | `server/agents.ts` `assignRelevance` |
| 1 | `[model_1 select]` → selected_context, alternate_context | `/api/context/select` (kind=default) | `agents.ts` `selectContext` |
| 1 | `[model_2 generate]~` → themes* (exactly 3) | `/api/themes` (kind=default) | `agents.ts` `generateThemes` |
| 2 | `[human select]` → topic | theme cards | `App.tsx` `pick` |
| 2 | `[model_2 expand]~` → topic_idea | `/api/topic/expand` | `agents.ts` `expandTopic` |
| 2 | `[model_3 expand]~` → image_ideation | `/api/ideation` (kind=image) | `agents.ts` `artistExpand` |
| 2 | `[human specify]` → paint_request | Paint chip / composer | `App.tsx` `paint` |
| 2 | `[model_4 translate]~` → positive/negative prompt | `/api/prompts/diffusion` | `agents.ts` `toDiffusionPrompts` |
| 2 | `[model_6 generate]~` → image | `/api/image/generate` | `imageModels.ts` `generateImage` |
| 2 | `[model_8 translate]~` → image_caption | `/api/vision/describe` (svg) | `vision.ts` `describeSvg` |
| 3 | `[human specify]` → edit_instruction | composer in Edit mode | `App.tsx` `editImage` |
| 3 | `[model_3 expand]~` → revision_idea | `/api/ideation` (kind=revision) | `artistExpand` |
| 3 | `[model_4 select]` → editing_model | `/api/edit/method` | `selectEditingMethod` |
| 3 | `[model_4 translate]~` → edit_prompt | `/api/edit/prompt` | `toEditPrompt` |
| 3 | `[model_7 modify]~` → image (new version; loop) | `/api/image/edit` | `imageModels.ts` `editImage` |
| 4 | `[human specify]` → advice_request | Advice chip / composer in Advice mode | `App.tsx` `advise` |
| 4 | `[model_3 generate]~` → suggestions* | `/api/advice` | `generateAdvice` |
| 5 | `[tool_1 extract]` → context_2 | `/api/context/extract` | as process 1 |
| 5 | `[model_8 translate]~` → photo_description | `/api/vision/describe` (photo) | `vision.ts` `describePhoto` |
| 5 | `[model_1 assign]` / `[model_1 select]` → selected_context_2 | `/api/context/assign`, `/api/context/select` (kind=photo) | as process 1 |
| 5 | `[model_2 generate]~` → photo_suggestions* | `/api/themes` (kind=photo) | `generateThemes` |
| 5 | `[human select]` → photo_topic | suggestion cards | `App.tsx` `pick` → `adaptPhoto` |
| 5 | `[model_3 expand]~` → photo_ideation | `/api/ideation` (kind=photo) | `artistExpand` |
| 5 | `[model_4 select]`, `[model_4 translate]~` | `/api/edit/method`, `/api/edit/prompt` | as process 3 |
| 5 | `[model_7 modify]~` → photo_edit | `/api/image/edit` (photo) | `imageModels.ts` `editPhoto` |
| 6 | `[model_5 extract]~` conversation_history → preferences | Finish chip → `/api/preferences/extract` | `agents.ts` `extractPreferences`; stored in `data/preferences.json` |
| 7 | `[tool_1 extract]` → future_context | `/api/context/extract` | as process 1 |
| 7 | `[model_1 select]` → future_selected_context | `/api/context/select` (kind=future) | `selectContext` |
| 7 | `[model_2 generate]~` → future_themes* | `/api/themes` (kind=future) | `generateThemes` |
| 7 | `[human select]` → future_topic | theme cards | `App.tsx` `pick` → `developFutureTheme` |
| 7 | `[model_3 expand]~` → future_ideation | `/api/ideation` (kind=future) | `artistExpand` |

Process 7 replaces process 1 when saved preferences exist and "Personalize" is on (👤 drawer).
