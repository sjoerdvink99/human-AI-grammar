# PLAN — System X (Diaolou heritage explorer & scene creator)

The design has no goal, descriptions, representation notes, references, or images. From the identifiers
(`heritage_knowledge`, `heritage_taxonomy`, `historical_scenes`, `diaolou_rendering`, `authenticity_rules`)
I infer: an application about the diaolou (fortified watchtowers of Kaiping, Guangdong) where people
**explore** heritage knowledge with narrated historical scenes, **ask** questions about it, and **create**
new imaginative scenes featuring a diaolou while keeping the tower architecturally authentic.

Repository is empty → minimal stack (own default, not confirmed interactively per experiment rules):
Vite + React + TypeScript frontend, Express (TypeScript via `tsx`) backend, zod validation, vitest tests.
All model steps go through `server/llm.ts → callModel()` which shells out to `claude -p --output-format json`
with `CLAUDECODE` removed from the environment.

## Representations

| id | type | contents | file |
|---|---|---|---|
| heritage_knowledge | `HeritageSection[]` (language) | curated encyclopedic text on diaolou, one entry per section | `shared/heritage.ts` |
| heritage_taxonomy | `TaxonomyNode` tree (graph) | topic hierarchy; leaves point to sections | `shared/heritage.ts` |
| historical_scenes | `HistoricalScene[]` (visual*) | SVG illustrations of historical moments, one per section | `shared/scenes.ts` |
| section | `string` section id (categorical selection) | chosen taxonomy leaf | client state `App/Explore` |
| section_content | `string` | text of the chosen section | returned by `tool1SelectSection` |
| historical_scene | `HistoricalScene` | the scene for that section | idem |
| narration | `string` | guide-style narration of the scene | `server/pipeline.ts` |
| question / answer | `string` | user question / grounded answer | `Ask.tsx`, `pipeline.ts` |
| authenticity_rules | `AuthenticityRule[]` {id, aspect, rule, forbiddenTerms} | constraints keeping the tower authentic | `shared/rules.ts` |
| diaolou_rendering | SVG string | the base diaolou tower drawing | `shared/diaolou.ts` |
| scene_settings | `SceneSettings` {era, season, timeOfDay, weather, style, viewpoint} | chosen via chip menus | `shared/types.ts` |
| idea | `string` | free-text idea for the scene | `Create.tsx` |
| category_descriptions | `CategoryDescription[]` {category, description} | idea matched onto descriptive categories | `pipeline.ts` |
| draft_prompt | `string` | expanded scene prompt | `pipeline.ts` |
| prompt (prompt_1/prompt_2) | `string` (+ change notes) | authenticity-revised prompt; prompt_2 = user's edit | `pipeline.ts`, `Create.tsx` |
| confirmation | `'confirmed'` | the user's go-ahead | `Create.tsx` |
| synthesis_request | `SynthesisRequest` record | prompt, settings, rules, count, seeds, rendering ref | `tool2Compose` |
| images | `GeneratedImage[]` (visual*) | composed SVG scenes containing the unaltered tower | `pipeline.ts` |
| saved_image | `SavedImage` | image persisted to the gallery | `data/gallery.json` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | human select section | taxonomy outline click — `client/Explore.tsx` |
| 1 | tool_1 select | `tool1SelectSection()` — `server/pipeline.ts` |
| 1 | model_1 generate~ narration | `model1Narrate()` — `server/pipeline.ts` |
| 2 | human specify question | question box — `client/Ask.tsx` |
| 2 | model_1 generate~ answer | `model1Answer()` |
| 3 | human select scene_settings | chip menus — `client/Create.tsx` |
| 3 | human specify idea | textarea — `client/Create.tsx` |
| 3 | model_1 match | `model1Match()` |
| 3 | model_1 expand~ | `model1Expand()` |
| 3 | model_1 modify~ | `model1Modify()` (+ code check of forbidden terms) |
| 3 | human select confirmation | "Confirm & render" button |
| 3 | tool_2 compose | `tool2Compose()` |
| 3 | model_2 modify~ | `model2Modify()` (scene around injected tower SVG) |
| 3 | human modify → loop to idea | "Revise idea" button, rounds kept in history |
| 4 | human modify prompt → prompt_2 | editable prompt textarea |
| 4 | model_1 modify~ → prompt_1 | "Re-check authenticity" → `model1Modify()` |
| 5 | human select → saved_image | "Save" on an image → `POST /api/gallery` |

## Open choices (defaults taken)
- Provider: Claude Code CLI; model_1 = `sonnet` (text), model_2 = `sonnet` with a different system prompt (SVG painter). Env-overridable.
- Images: no raster image model is available, so model_2 paints SVG scenes; the tower SVG is injected by code (cannot be altered except placement/tint) — enforcement of authenticity at the point of production.
- Persistence: gallery in `data/gallery.json`; creation rounds in browser localStorage.
- Layout: top tabs Explore (taxonomy | section+scene+narration | Ask panel), Create, Gallery.
