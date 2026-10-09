# Plan — System X (news illustration explorer)

Design: `design.json` (19 processes, no representation descriptions, no references, no images).
Repository was empty → proposed stack (taken as default without waiting):

- **Backend**: Node + Express + TypeScript (run with `tsx`). All model calls go through one
  function `callModel()` in `server/provider.ts`, which shells out to `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment. Swapping provider = replacing that function.
- **Frontend**: React + Vite + TypeScript, plain CSS.
- **Persistence**: JSON files in `data/` (style knowledge base, gallery) + generated images in `data/images/`.

## Actors

| Actor | Design meaning | Implementation |
| --- | --- | --- |
| model_1 | language model | `callModel` with a text/JSON schema prompt (`server/model1.ts`) |
| model_2 | sentence embedding model | `callModel` asked to score a text on a fixed list of 48 visual/semantic axes → numeric vector; asymmetric "query" vs "passage" prompts (`server/model2.ts`) |
| model_3 | text-to-image model | `callModel` asked to render the prompt as a single self-contained SVG illustration; output validated + sanitised (`server/model3.ts`) |
| tool_1 | prompt construction + gallery management | `server/tool1.ts` (compose prompts, palette, gallery records, removal) |
| tool_2 | asymmetric semantic search | `server/tool2.ts` cosine similarity on mean-centred vectors |

## Representations (inferred — design gives no descriptions)

| id | type | contents | file |
| --- | --- | --- | --- |
| article | `string` | article body text pasted by the illustrator | `src/App.tsx` state, `server/model1.ts` |
| headline | `string` | article headline | `src/App.tsx` |
| keywords* / tones* | `string[]` (exactly 10 each) | short noun phrases / emotion words from the article | `shared/types.ts` `Suggestions` |
| keyword, tone | `string` selection | the item currently expanded | `src/components/ArticlePanel.tsx` |
| keyword_icons*, tone_icons* | `string[]` (10) | concrete, depictable visual concepts | `Expansions` map |
| selected_keywords*, selected_tones*, selected_keyword_icons*, selected_tone_icons* | `string[]` selection | checked chips | `Selections` in `App.tsx` |
| default_generation_styles* | `string[]` | `photo`, `painting`, `collage` (3) | `server/styles.ts` |
| *_prompts* | `ImagePrompt[]` `{subject, style, text, source}` | composed text-to-image prompts | `server/tool1.ts` |
| *_images* / custom_image / headline_image | `GalleryItem` w/ SVG file | generated illustrations | `server/tool1.ts` |
| style_catalog* | `string[]` (125) | curated artistic style names | `server/styles.ts` |
| style_description_prompts* | `string[]` | per-style description requests | `server/model1.ts` |
| style_descriptions* | `string[]` | 1–2 sentence visual characteristics | `data/style_kb.json` |
| style_knowledge_base* | `StyleRecord {name, description}` | | `data/style_kb.json` |
| style_embeddings* | `number[48][]` | | `data/style_kb.json` |
| style_query | `string` | phrase describing a desired style | `StyleBrowser.tsx` |
| style_query_embedding / subject_embedding | `number[48]` | | `server/model2.ts` |
| style_recommendations* / subject_style_recommendations* | `StyleMatch {name, description, score}` (top 10) | | `server/tool2.ts` |
| subject_palette* | `string[]` | every keyword/tone/icon the illustrator has selected (deduped) | `App.tsx` (`composeSubjectPalette`) |
| style_subject / searched_style_subject / default_style_subject | `string` selection | subject chosen in the style browser palette | `StyleBrowser.tsx` |
| default_explorer_styles* | `string[]` (12 predefined) | | `server/styles.ts` |
| custom_subject | `string` | free subject | `GeneratePanel.tsx` |
| custom_prompt | `string` | free text-to-image prompt | `GeneratePanel.tsx` |
| gallery* | `GalleryItem {id, prompt, subject, style, source, status, file, createdAt}` | | `data/gallery.json` |
| gallery_view | visual grid | | `Gallery.tsx` |
| discarded_images* | `string[]` ids | | `Gallery.tsx` |

## Transformations (process order)

| # | Step | Function / component | File |
| --- | --- | --- | --- |
| 1 | model_1 generate keywords+tones | `suggestKeywordsAndTones()` ← POST `/api/suggest` | `server/model1.ts` |
| 2 | human select keyword → model_1 expand | "expand" button on chip → `expandConcept(kind='keyword')` POST `/api/expand` | `ArticlePanel.tsx`, `model1.ts` |
| 3 | human select tone → model_1 expand | same with `kind='tone'` | same |
| 4–7 | human select (checkbox chips) → tool_1 compose (× 3 default styles) → model_3 generate | "Generate from selection" → POST `/api/generate` `{source, subjects}` → `composeDefaultPrompts()` → `generateImage()` | `GeneratePanel.tsx`, `tool1.ts`, `model3.ts` |
| 8 | tool_1 compose description prompts → model_1 generate → tool_1 compose KB → model_2 translate | `npm run build-styles` (also auto-run on server start if KB missing) | `scripts/build-style-kb.ts` |
| 9 | human specify query → model_2 translate → tool_2 match | search box in Style Browser → POST `/api/styles/search` | `StyleBrowser.tsx`, `model2.ts`, `tool2.ts` |
| 10 | human select subject → model_2 translate → tool_2 match | clicking a palette subject → POST `/api/styles/for-subject` | same |
| 11 | human select styles → tool_1 compose → model_3 | check recommended styles → "Generate" | `StyleBrowser.tsx` → `/api/generate` (`subjectStyle`) |
| 12 | human select subject + searched styles → compose → model_3 | same panel, search results list | `searchedStyle` |
| 13 | human select subject + predefined styles → compose → model_3 | predefined style list | `defaultStyle` |
| 14 | human specify custom subject → compose (× 3 default styles) → model_3 | custom subject input | `GeneratePanel.tsx` |
| 15 | model_3 generate from custom prompt | custom prompt textarea | `GeneratePanel.tsx` |
| 16 | model_3 generate from headline | auto-triggered when the article is submitted with a headline | `App.tsx` → `/api/generate` (`headline`) |
| 17 | tool_1 compose subject palette | derived from selections, accumulated | `App.tsx` `composeSubjectPalette` |
| 18 | tool_1 compose gallery → translate to view | job queue appends `GalleryItem`s; UI polls `/api/gallery` | `tool1.ts`, `Gallery.tsx` |
| 19 | human select discarded → tool_1 modify → translate | select images, "Remove selected" → DELETE `/api/gallery` | `Gallery.tsx`, `tool1.ts` |

## Open choices (defaults taken)

- Image generation: no image API available → model_3 produces SVG illustrations via Claude CLI.
- Embeddings: no embedding model available → model_2 = Claude scoring 48 fixed axes (asymmetric prompts).
- Layout: three columns — Article & suggestions | Generate + Style browser (tabs) | Oeuvre gallery.
- Concurrency: image jobs run 3 at a time on the server queue; UI shows pending/failed cards with retry.
