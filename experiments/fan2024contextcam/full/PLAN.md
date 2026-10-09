# PLAN — System X (mobile context-aware image co-creation assistant)

Design: `design.json` (7 processes, no references, no images).

## Stack (repository was empty)

- **Server**: Node 20 + Express, TypeScript run with `tsx`. One module per actor/step group in `server/`.
- **Client**: React 18 + Vite + TypeScript, single page rendered as a phone-sized chat (the design says "mobile assistant").
- **Model provider**: every model step goes through one function `callModel()` in `server/llm.ts`, which spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swapping providers = rewriting that one function.
- **Image models** (model_6 diffusion, model_7 conditional editing): no diffusion API is available, so the image provider
  `server/imageModels.ts` asks Claude (via `callModel`) to paint/edit **SVG** images. Kept behind `generateImage()` / `editImage()` so a real
  diffusion backend can replace it. Photo edits are SVG compositions with the uploaded photo as the base layer.
- **Vision** (model_8): `claude -p` with only the `Read` tool enabled and the image written to a temp dir passed via `--add-dir`.
- **Persistence**: preferences (process 6 output) in `data/preferences.json`; session state in the browser.

## Representations

| id | type (TS) | contents | file |
|---|---|---|---|
| request | `string` | user's request for painting ideas | client/src/App.tsx |
| context / context_2 / future_context | `ContextRecord` (location, screen_content, facial_expression, weather, music, time) | tool_1 output | shared/types.ts, server/contextTool.ts |
| standard_vector / vice_vector | `Record<ContextKey, number>` 0..1 | model_1 relevance scores, shown as bars | shared/types.ts |
| selected_context / alternate_context / future_selected_context | `Partial<ContextRecord>` | subset of context keys (validated ⊂ context) | shared/types.ts |
| themes / photo_suggestions / future_themes | `string[]` exactly 3 | tappable cards | shared/types.ts |
| topic / photo_topic / future_topic | `string` | chosen card | client |
| topic_idea, image_ideation, revision_idea, photo_ideation, future_ideation | `string` | agent texts in chat | client |
| paint_request, edit_instruction, advice_request, photo_request, future_request | `string` | composer input | client |
| positive_prompt / negative_prompt | `string` | shown collapsible under image | server/agents.ts |
| image (versions) / photo_edit | `ImageVersion {svg, id}` | image bubble; all versions kept | client |
| image_caption / photo_description | `string` | caption under image/photo | server/vision.ts |
| editing_model / photo_editing_model | `EditingMethod` enum: `instruct_edit`, `inpaint_add`, `remove_replace`, `style_transfer`, `background_replace`, `color_light` | chip | shared/types.ts |
| edit_prompt / photo_edit_prompt | `string` | collapsible | server |
| suggestions | `string[]` (3–5) | list, not applied | server |
| photo | data URL (JPEG, downscaled ≤768px) | upload | client |
| conversation_history | `string` (transcript) | built from chat log | client |
| preferences | `{subjects[], styles[], themes[], summary}` | stored JSON, editable panel view | data/preferences.json |

## Transformations (process order)

| P | actor op | endpoint / function | file |
|---|---|---|---|
| 1 | tool_1 extract | `POST /api/context/extract` → `extractContext()` (browser sensors + time + Open-Meteo weather) | server/contextTool.ts, client/src/sensors.ts |
| 1 | model_1 assign | `/api/context/assign` → `assignRelevance()` | server/agents.ts |
| 1 | model_1 select | `/api/context/select` → `selectContext()` | server/agents.ts |
| 1 | model_2 generate~ | `/api/themes` → `generateThemes()` | server/agents.ts |
| 2 | human select | ThemeCards click | client |
| 2 | model_2 expand~ | `/api/topic/expand` → `expandTopic()` | agents.ts |
| 2 | model_3 expand~ | `/api/ideation` (kind=image) → `artistExpand()` | agents.ts |
| 2 | human specify | composer "Paint" / Paint button | client |
| 2 | model_4 translate~ | `/api/prompts/diffusion` → `toDiffusionPrompts()` | agents.ts |
| 2 | model_6 generate~ | `/api/image/generate` → `generateImage()` | imageModels.ts |
| 2 | model_8 translate~ | `/api/vision/describe` → `describeImage()` | vision.ts |
| 3 | human specify | composer in Edit mode | client |
| 3 | model_3 expand~ | `/api/ideation` (kind=revision) | agents.ts |
| 3 | model_4 select | `/api/edit/method` → `selectEditingMethod()` | agents.ts |
| 3 | model_4 translate~ | `/api/edit/prompt` → `toEditPrompt()` | agents.ts |
| 3 | model_7 modify~ | `/api/image/edit` → `editImage()`; loop: new image version, repeat until user stops | imageModels.ts |
| 4 | human specify | "Advice" shortcut or composer in Advice mode | client |
| 4 | model_3 generate~ | `/api/advice` → `generateAdvice()` | agents.ts |
| 5 | tool_1 extract | same as P1 | |
| 5 | model_8 translate~ | `/api/vision/describe` (photo) | vision.ts |
| 5 | model_1 assign / select | same endpoints, photo variant (only selected_context_2 kept) | agents.ts |
| 5 | model_2 generate~ | `/api/themes` (kind=photo) | agents.ts |
| 5 | human select | suggestion cards | client |
| 5 | model_3 expand~ | `/api/ideation` (kind=photo) | agents.ts |
| 5 | model_4 select / translate~ | `/api/edit/method`, `/api/edit/prompt` (photo) | agents.ts |
| 5 | model_7 modify~ | `/api/image/edit` (photo base) | imageModels.ts |
| 6 | model_5 extract~ | "Finish" button → `/api/preferences/extract` → `extractPreferences()` | agents.ts |
| 7 | tool_1 extract | same | |
| 7 | model_1 select | `/api/context/select` (kind=future, with preferences, no vectors) | agents.ts |
| 7 | model_2 generate~ | `/api/themes` (kind=future) | agents.ts |
| 7 | human select | cards | client |
| 7 | model_3 expand~ | `/api/ideation` (kind=future) | agents.ts |

## Open choices (defaults taken)

- Provider: Claude Code CLI (`sonnet` alias, override with `CLAUDE_MODEL`).
- Images: SVG painted by the LLM behind a swappable image-model interface.
- Context sensors: browser time, geolocation (opt-in) + Open-Meteo weather (opt-in), screen content as paste field, facial expression as a menu (no camera), music as text field; "Simulate" button fills sample values.
- Process 7 trigger: when stored preferences exist and "Personalize" is on, the Recommend action runs process 7 instead of process 1.
- Process 6 trigger: a "Finish" button that ends the conversation.
- Layout: phone frame chat with shortcut chips (Recommend, Paint, Advice, Photo, Finish), a context drawer, and a preferences drawer.
