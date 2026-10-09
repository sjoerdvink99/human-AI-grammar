# PLAN — System X

The design has no goal, description, representation descriptions, references or images, so every
meaning below is inferred from the expressions. My reading:

> A researcher pastes a scholar profile URL plus an intent (e.g. "faculty job talk", "research
> statement"). The papers are fetched, a model tags each with topics, the human fixes the topics and
> picks papers. From the selected papers the system helps craft a **research perspective** — the
> overarching story of the body of work — either **top-down** (pick a framing framework, the model
> proposes many candidate perspectives, embeddings + a diversity score narrow them to a few
> "sparks", the human picks one) or **bottom-up** (the human groups papers, the model writes the
> perspective from the grouping). Perspectives are refined with field locking. Finally perspectives
> become slides (model-generated illustration + composed slide, or a rationale slide) and chosen
> slides are composed into a deck.

## Stack (empty repo → minimal stack, default taken)

- Single package, TypeScript everywhere.
- Backend: Node 20 + Express (`server/`). Model calls through one function `callModel()` in
  `server/llm.ts` that shells out to `claude -p --output-format json` with `CLAUDECODE` removed.
- Frontend: React 18 + Vite (`src/`), no UI library, plain CSS.
- Persistence: browser `localStorage` (one project at a time); no database.
- Scraping: `cheerio` for Google Scholar HTML; Semantic Scholar / DBLP APIs as alternate URL
  kinds; `demo` keyword loads a bundled sample profile (offline testing).

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| scholar_url | string | profile URL (Google Scholar, Semantic Scholar, DBLP) or `demo` | src/types.ts `Project.scholarUrl` |
| intent | string | what the perspective is for (job talk, statement, grant…) | `Project.intent` |
| papers (*) | `Paper[]` {id,title,authors,venue,year,citations,url,abstract?} | fetched publications | `Project.papers` |
| paper_topics (v1 model, v2 human) | `PaperTopics` {topics:string[], assignments: Record<paperId,string[]>} | topic labels per paper | `Project.paperTopics` (+ `paperTopicsOriginal`) |
| selected_papers (*) | `string[]` of paper ids | selection into papers | `Project.selectedPaperIds` |
| framework (1 top-down, 2 bottom-up) | `Framework` enum | narrative framing: problem-driven, thematic pillars, chronological arc, methods-to-impact, vision-first | `Project.topdown.framework`, `Project.bottomup.framework` |
| candidate_perspectives (*) | `Perspective[]` | ~8 generated candidates | `Project.topdown.candidates` |
| embeddings (*) | `number[][]` | one vector per candidate | `Project.topdown.embeddings` |
| scores (*) | `number[]` | distinctiveness score per candidate | `Project.topdown.scores` |
| sparks (*) | `Perspective[]` (indices) | top-k diverse candidates | `Project.topdown.sparkIdx` |
| topdown_perspective / bottomup_perspective | `Perspective` {title, oneLiner, narrative, themes:[{name,description,paperIds}], futureDirections} | the chosen/generated perspective; version history kept | `Project.topdown.history`, `Project.bottomup.history` |
| locked_fields (1,2) | `LockedFields` record of booleans per Perspective field | fields the model must keep | component state passed to refine call |
| paper_grouping | `{groups:[{name,paperIds}]}` | human-made groups | `Project.bottomup.grouping` |
| slide_request (1,2) | `SlideKind` enum: overview / themes / future | slide type to make | `SlidesPanel` state |
| illustration (1,2) | SVG string | model-generated illustration | `Slide.illustrationSvg` |
| rationale_strategy | enum: chronological / methodological / problem-solution / convergence | how to explain the grouping | `RationalePanel` state |
| rationale | string | generated rationale text | `Project.rationale` |
| rationale_confirmation | enum accept / regenerate | human verdict | button |
| slide_1, slide_2, slide_3 | `Slide` {id, source, svg} | composed 1280×720 SVG slides | `Project.slides` |
| chosen_slides (*) | `string[]` slide ids, ordered | selection | `DeckPanel` state |
| slide_deck | HTML document of chosen SVG slides | downloadable deck | generated in `src/compose.ts` |

## Transformations (process order)

| P | actor op | implementation | file |
|---|---|---|---|
| 1 | tool_1 execute | `POST /api/fetch-papers` → `fetchPapers()` | server/scholar.ts |
| 1 | model_1 assign | `POST /api/assign-topics` → `assignTopics()` | server/steps.ts |
| 1 | human modify | `TopicEditor` (rename/merge/delete topics, toggle per-paper tags) | src/components/PapersView.tsx |
| 1 | human select | paper checkboxes, select-by-topic | src/components/PapersView.tsx |
| 2 | human specify | framework buttons | src/components/TopDownView.tsx |
| 2 | model_1 generate~ | `POST /api/topdown/candidates` → `generateCandidates()` | server/steps.ts |
| 2 | model_2 translate | `POST /api/embed` → `embedTexts()` (separate model role/config) | server/steps.ts |
| 2 | tool_2 evaluate | `scoreCandidates()` (mean cosine distance) | src/analysis.ts |
| 2 | tool_2 select | `selectSparks()` (greedy max-min diversity, k=3) | src/analysis.ts |
| 2 | human select | spark cards "Use this perspective" | src/components/TopDownView.tsx |
| 3/5 | human modify | `PerspectiveEditor` editable fields | src/components/PerspectiveEditor.tsx |
| 3/5 | human specify | lock toggles per field | src/components/PerspectiveEditor.tsx |
| 3/5 | model_1 modify~ | `POST /api/refine` → `refinePerspective()`; loop: new version pushed, history kept | server/steps.ts |
| 4 | human specify | framework buttons | src/components/BottomUpView.tsx |
| 4 | human assign | group board: assign each selected paper to a named group | src/components/BottomUpView.tsx |
| 4 | model_1 generate~ | `POST /api/bottomup/generate` → `generateBottomUp()` | server/steps.ts |
| 6/7 | human specify | slide kind buttons | src/components/SlidesView.tsx |
| 6/7 | model_3 generate~ | `POST /api/illustration` → `generateIllustration()` (SVG, sanitised) | server/steps.ts |
| 6/7/8/9 | tool_3 compose | `composeSlide()`, `composeRationaleSlide()`, `composeDeck()` | src/compose.ts |
| 8 | human specify | rationale strategy buttons | src/components/SlidesView.tsx |
| 8 | model_1 generate~ | `POST /api/rationale` → `generateRationale()` | server/steps.ts |
| 8 | human specify | Accept / Regenerate buttons (confirmation) | src/components/SlidesView.tsx |
| 9 | human select | slide checkboxes + ordering | src/components/DeckView.tsx |
| 9 | tool_3 compose | deck HTML download / preview | src/compose.ts |

## Open choices and defaults taken

- Layout: left nav of steps (1 Papers → 2 Perspective (top-down / bottom-up tabs) → 3 Slides → 4 Deck).
- Model roles: model_1 = `sonnet` (writing), model_2 = `haiku` (embedding into fixed semantic axes,
  since no embedding API is available), model_3 = `sonnet` (SVG illustration, since no image model).
- No new steps added to the design.
