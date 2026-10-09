# PLAN — System X (article-to-illustration explorer)

The design has 19 processes, no descriptions, no representation descriptions, no references, no images.
Read as a whole: a user pastes a news-style **article**; a text model extracts **keywords** and **tones**,
expands chosen ones into concrete **icons**; selected items form a **subject palette**; subjects are rendered
by an image model in **styles** (defaults, searched, or recommended from an embedded style knowledge base);
every generated image lands in one **gallery** where the user discards images they don't want.

## Stack (repo was empty; default taken without waiting)

- Node 20 + Express backend (`server/`), no-build vanilla JS single page (`public/`), `node --test` tests.
- All model steps go through one function `callModel()` in `server/llm.js`, which runs
  `claude -p --output-format json` with `CLAUDECODE` removed from the env. Swap the provider there.
- No image API is available, so **model_3 produces SVG illustrations** (an image model substitute), validated
  and sanitized server-side, rendered as `<img src="data:image/svg+xml…">`.
- No embedding API is available, so **model_2 translates text into a fixed 32-axis semantic vector**
  (the model rates each axis 0–10; vectors are normalized). Same axes for styles, queries, and subjects.

## Representations

| id | type | contents | file |
|---|---|---|---|
| article | string | pasted article text | public/app.js `state.article` |
| keywords | string[] | 5–10 concrete key noun phrases from the article (validated: non-empty, deduped, ≤ 60 chars) | `state.keywords` |
| tones | string[] | 3–6 emotional tones (single adjectives/short phrases) | `state.tones` |
| keyword / tone | string | the single item being expanded | arg of `expandKeyword` / `expandTone` |
| keyword_icons / tone_icons | {source, icon}[] | 5–8 concrete depictable objects per expanded item | `state.keywordIcons`, `state.toneIcons` |
| default_generation_styles | string[] | fixed 4 styles used by P4–7, P14 | server/styles.js |
| selected_keywords / _tones / _keyword_icons / _tone_icons | Set<string> | multi-select chips | `state.sel.*` |
| *_prompts | string[] | "`<subject>`, in the style of `<style>`" | composed by `composePrompts` (server/tools.js, mirrored in public/tools.js) |
| *_images | ImageRecord[] | {id, process, subject, style, prompt, svg, status} | `state.images[process]` |
| subject_palette | string[] | union of all selected items (P17) | `composeSubjectPalette` |
| style_catalog | string[] | ~32 named art styles | server/styles.js |
| style_description_prompts | string[] | per-style description requests | `composeStyleDescriptionPrompts` |
| style_descriptions | string[] | 1–2 sentence visual description per style | model_1 |
| style_knowledge_base | {name, description}[] | records | data/style_kb.json |
| style_embeddings | number[32][] | model_2 vectors | data/style_kb.json |
| style_query / style_query_embedding | string / number[] | search box text / its vector | P9 |
| style_subject / subject_embedding | string / number[] | palette subject / its vector | P10 |
| style_recommendations / subject_style_recommendations | {name, description, score}[] | top-8 matches | tool_2 `matchStyles` |
| default_explorer_styles | string[] | fixed 8 styles in the explorer | server/styles.js |
| custom_subject | string | typed subject | P14 |
| custom_prompt / custom_image | string / ImageRecord | free prompt / one image | P15 |
| headline / headline_image | string / ImageRecord | headline field / one image | P16 |
| gallery | GalleryRecord[] | all image records composed (P18), minus discarded (P19) | `composeGallery`, `state.discarded` |
| gallery_view | DOM grid | rendered gallery | `renderGallery` |
| discarded_images | Set<id> | images marked for discard | `state.discardMarks` |

## Transformations

| P | step | implementation |
|---|---|---|
| 1 | model_1 generate | POST /api/analyze → `extractKeywordsAndTones` (server/models.js) |
| 2/3 | human select → model_1 expand | "icons" button on a keyword/tone chip → POST /api/expand → `expandToIcons` |
| 4–7 | human select (chip toggles) → tool_1 compose → model_3 generate | "Generate" under each list → `composePrompts` → POST /api/image per prompt → `generateImage` |
| 8 | tool_1 compose → model_1 generate → tool_1 compose → model_2 translate | server start: `buildStyleKnowledgeBase` (cached to data/style_kb.json) |
| 9 | human specify → model_2 translate → tool_2 match | search box → POST /api/styles/search → `embedTexts` + `matchStyles` |
| 10 | human select subject → model_2 translate → tool_2 match | subject menu → POST /api/styles/for-subject |
| 11/12/13 | human select styles (+subject) → tool_1 compose → model_3 generate | select recommendations / defaults → Generate |
| 14 | human specify → tool_1 compose → model_3 generate | custom subject × default styles |
| 15 | model_3 generate | custom prompt → one image |
| 16 | model_3 generate | headline → one image |
| 17 | tool_1 compose | `composeSubjectPalette`, recomputed on every selection change |
| 18 | tool_1 compose → tool_1 translate | `composeGallery` + `renderGallery`, recomputed when any image collection changes |
| 19 | human select → tool_1 modify → tool_1 translate | click cards to mark, "Discard selected" → `discardImages` → re-render |

## Open choices (defaults taken)

- Layout: left work area with tabs (Article · Style explorer · Custom), right column always shows the gallery.
- Persistence: client state in localStorage; style KB cached on disk.
- Models: model_1 = haiku (text), model_2 = haiku (axis embedding), model_3 = sonnet (SVG); env-overridable.
- Image concurrency: 3 parallel model_3 calls (server queue); each image appears as it finishes, with a retry on failure.
- No extra steps are added to the design.
