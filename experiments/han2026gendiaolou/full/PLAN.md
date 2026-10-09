# Plan — System X (Diaolou heritage explorer + scene creator)

Design: `design.json` (5 processes, no references, no images). Repository was empty.

## Stack (recommended default, taken)
- Node 20 + Express backend (`server/`), no-build vanilla JS/HTML/CSS frontend (`public/`).
- Every `model_1` step goes through `server/llm.js#callModel()` which runs `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment. Swap provider by replacing this one function.
- `model_2` (image-to-image) goes through `server/imageModel.js#modifyImage()`. No image API is available, so the default provider uses the same `callModel()` to produce SVG layers (sky/background, foreground, palette) that are composited in code around the unchanged base Diaolou rendering, plus a deterministic style filter. Swap for a real img2img backend (e.g. a ComfyUI server consuming the `synthesis_request`) by replacing this function.
- Tests: `node --test`.
- Persistence: session state in the browser; saved images on disk in `data/saved/`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| heritage_knowledge | `KnowledgeEntry[]` (language) | curated texts, each with id/title/category/text | server/content.js |
| heritage_taxonomy | tree `{id,label,description,children}` (graph) | functions, materials, crown styles | server/content.js; outline view in public/app.js |
| historical_scenes | `{section → svg url}` (visual)* | one background scene per section | public/assets/scene-*.svg |
| section | `'background'\|'reconstruction'\|'futures'` (categorical) | the opened section | client state `section` |
| section_content | language | section materials (from tool_1) | server/pipeline.js#selectSection |
| historical_scene | visual | section background | same |
| narration | language | persona narration | server/pipeline.js#narrateSection |
| question / answer | language | visitor question / persona answer | server/pipeline.js#answerQuestion |
| authenticity_rules | `Rule[]` record | id, text, themes, forbiddenTerms | server/content.js |
| diaolou_rendering | visual (SVG) | base tower rendering | public/assets/diaolou-base.svg |
| scene_settings | record `{theme, style, timeOfDay, weather}` | theme + visual presets | client form; validated in server/validate.js |
| idea | language | visitor scene description | client textarea |
| category_descriptions | language* | matched knowledge entries | server/pipeline.js#matchCategories |
| draft_prompt | language | expanded prompt | server/pipeline.js#expandPrompt |
| prompt (v1, v2) | language | constrained prompt; v2 = visitor's edit | server/pipeline.js#applyAuthenticityRules; client prompt history |
| confirmation | categorical | accept button | client |
| synthesis_request | record | node-based workflow graph (LoadImage → encode → sampler → decode, batch 4) | server/pipeline.js#composeSynthesisWorkflow |
| images | visual* | 4 generated SVG images | server/imageModel.js |
| saved_image | visual | kept image | server/index.js `/api/saved` |

## Transformations

| process | actor op | function / component |
|---|---|---|
| P1 | human select | section tabs (`public/app.js` `openSection`) |
| P1 | tool_1 select | `selectSection()` |
| P1 | model_1 generate~ | `narrateSection()` |
| P2 | human specify | persona chat input |
| P2 | model_1 generate~ | `answerQuestion()` |
| P3 | human select | theme + preset controls |
| P3 | human specify | idea textarea |
| P3 | model_1 match | `matchCategories()` (ids validated against knowledge) |
| P3 | model_1 expand~ | `expandPrompt()` |
| P3 | model_1 modify~ | `applyAuthenticityRules()` (forbidden terms enforced in code) |
| P3 | human select | "Accept prompt & generate" |
| P3 | tool_2 compose | `composeSynthesisWorkflow()` |
| P3 | model_2 modify~ | `modifyImage()` ×4 |
| P3 | human modify (loop) | "Revise idea" → back to idea, earlier rounds kept |
| P4 | human modify | edit prompt textarea |
| P4 | model_1 modify~ (loop) | "Revalidate" → `applyAuthenticityRules()` |
| P5 | human select | click image on canvas → "Save" |

## Open choices (defaults taken)
Layout: two-module app (Knowledge Module / GenAI Module tabs). Persona: invented returnee tower-builder. Images: SVG compositing provider (see above). Details in NOTES.md.
