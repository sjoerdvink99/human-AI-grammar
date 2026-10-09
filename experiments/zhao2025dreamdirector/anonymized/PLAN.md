# PLAN — "System X" implementation

The design has no goal, description, representation notes, references or images; identifiers are opaque (`r1`…`r23`).
The plan therefore starts with an **interpretation** inferred purely from the structure:

* two humans with distinct roles: `human_1` writes, specifies, evaluates and records audio;
  `human_2` only *selects* (chips, categorical values, images, reactions) → an **adult/parent** (human_1) and a **child** (human_2)
  co-creating on one shared device;
* `model_1` is a text model, `model_2` generates visuals from instruction text → an illustrator;
* the end product (`r23: artifact multimodal`) is composed by a tool from page texts (`r20*`) and page images (`r22*`)
  → an **illustrated picture book**.

So the app is **"Storynest"**: a parent and child turn a piece of everyday text into an illustrated picture book.

## Representations

| id | type (role medium) | contents (inferred) | file |
|---|---|---|---|
| r1 sourceText | artifact language | text the parent pastes: something from the child's day, a lesson, a short tale | `public/app.js` (state.sourceText) |
| r2 storySeed | artifact language | child-friendly retelling of r1 (60–140 words) | state.storySeed |
| r3 elements* | artifact language* | 6–10 short story elements (characters, objects, places, actions) extracted from r2 | state.elements |
| r4 pickedElements* | selection language* | elements the child taps | state.pickedElements |
| r5 themes* | selection categorical* | values from a fixed set of 8 themes (friendship, courage, …), validated server-side | state.themes, `server/schemas.js` THEMES |
| r6 hero | artifact language | main character as the parent describes it | state.hero |
| r7 setting | artifact language | where/when the story happens | state.setting |
| r8 ideas* | artifact language* | 3 one-paragraph story ideas | state.ideas |
| r9 pickedIdeas* | selection language* | ideas the child chooses (≥1) | state.pickedIdeas |
| r10 direction | instruction language | parent's instruction for the story (tone, length, lesson) | state.direction |
| r11 outline | artifact language | story outline incl. hero's visual look | state.outline |
| r12 imagePrompt (versions) | instruction language | illustration prompt for the hero/cover; versions kept | state.imagePrompts[] |
| r13 images* | artifact visual* | 3 candidate SVG illustrations per round; rounds kept | state.rounds[] |
| r14 feedback | evaluation language | parent's critique of current images | state.rounds[i].feedback |
| r15 chosenImage | artifact visual | the image the child picks (the cover) | state.chosenImage |
| r16 story | artifact language | full story text (title + paragraphs) | state.story |
| r17 review | evaluation language | parent's written review of the story | state.review |
| r18 narration | artifact audio | parent's recording of reading the story aloud (MediaRecorder) | state.narration |
| r19 reactions* | selection categorical* | child's reaction stickers from a fixed set of 6 | state.reactions |
| r20 pages* | artifact language* | story split into 4–8 page texts | state.pages |
| r21 pagePrompts* | instruction language* | one illustration prompt per page | state.pagePrompts |
| r22 pageImages* | artifact visual* | one SVG per page | state.pageImages |
| r23 book | artifact multimodal | composed picture book (HTML: page text + picture) | state.book, `public/compose.js` |

## Transformations

| # | actor op | function / component | file |
|---|---|---|---|
| P1.1 | model_1 modify~ r1→r2 | `POST /api/adapt` → `adaptSource` | server/operations.js |
| P1.2 | model_1 extract r2→r3* | `POST /api/extract` → `extractElements` | server/operations.js |
| P1.3 | human_2 select r3*→r4* | tappable element chips | public/app.js `stepElements` |
| P1.4 | human_2 select →r5* | theme buttons | `stepElements` |
| P1.5 | human_1 specify →r6 | hero text field | `stepHeroSetting` |
| P1.6 | human_1 specify →r7 | setting text field | `stepHeroSetting` |
| P2.1 | model_1 generate~ →r8* | `POST /api/ideas` → `generateIdeas` | operations.js |
| P2.2 | human_2 select r8*→r9* | idea cards | `stepIdeas` |
| P2.3 | human_1 specify →r10 | direction text field | `stepIdeas` |
| P2.4 | model_1 generate~ →r11 | `POST /api/outline` → `generateOutline` | operations.js |
| P2.5 | model_1 expand~ r11→r12 | `POST /api/image-prompt` → `expandImagePrompt` | operations.js |
| P2.6 | model_2 generate~ r12→r13* | `POST /api/illustrate` → `illustrate` (×3 parallel) | operations.js |
| P3.1 | human_1 specify →r14 | feedback field under image gallery | `stepImages` |
| P3.2 | model_1 modify~ r12+r13+r14→r12_2 | `POST /api/revise-prompt` → `reviseImagePrompt` | operations.js |
| P3.3 | model_2 generate~ r12_2→r13* (loop) | `illustrate` again; new round, old rounds kept | operations.js |
| P4.1 | human_2 select r13*→r15 | tap one image | `stepImages` |
| P4.2 | model_1 generate~ →r16 | `POST /api/story` → `writeStory` | operations.js |
| P4.3 | human_1 evaluate →r17 | review text field | `stepStory` |
| P4.4 | human_1 generate →r18 | record button (MediaRecorder) | `stepStory` |
| P4.5 | human_2 select →r19* | reaction stickers | `stepStory` |
| P5.1 | model_1 decompose~ r16→r20* | `POST /api/pages` → `decomposePages` | operations.js |
| P5.2 | model_1 expand~ r20*→r21* | `POST /api/page-prompts` → `expandPagePrompts` | operations.js |
| P5.3 | model_2 generate~ r21*→r22* | `illustrate` per page (parallel) | operations.js |
| P5.4 | tool compose →r23 | `composeBook` (deterministic) | public/compose.js |

## Images
None in the design.

## Open choices (defaults taken)
* **Model provider**: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed), behind `callModel()` in `server/llm.js`.
* **model_2 (visual)**: no image API is available → model_2 is a separately-configured Claude call that returns **SVG**; rendered via `<img src=data:…>` so scripts can't run; sanitised server-side.
* **Stack**: Node 20 + Express backend, no-build vanilla JS front end (ES modules). Tests with `node --test`.
* **Persistence**: browser localStorage (audio kept only in memory). No database.
* **Layout**: single page wizard with a step rail (Process 1…5), "Parent" / "Child" badges on each control.
