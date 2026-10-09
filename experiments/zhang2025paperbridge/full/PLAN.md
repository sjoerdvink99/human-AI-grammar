# PLAN — System X (research narrative builder)

Plan written per the implement skill; defaults taken without waiting for confirmation (controlled experiment).

## Stack (repo was empty)

- **Backend**: Node 20 + Express + TypeScript (`server/`), run with `tsx`.
- **Frontend**: React 18 + Vite + TypeScript (`web/`), plain CSS, no UI kit.
- **Validation**: `zod` schemas shared in `shared/types.ts`.
- **Model provider**: one function `callModel()` in `server/model.ts`, which spawns
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env.
  Swap the provider by editing that single function.
- **tool_1** (Scholar retrieval): Node scraper of the public Google Scholar profile page (`server/tools/scholar.ts`),
  plus a built-in demo profile for offline runs.
- **tool_2** (evaluation + ranking): deterministic TypeScript (`server/tools/ranking.ts`).
- **tool_3** (PowerPoint library): `pptxgenjs` (`server/tools/slides.ts`); SVG→PNG via `@resvg/resvg-js`.
- **Persistence**: client state, mirrored to `localStorage`. No database.

## Representations

| id | type | contents | file |
|---|---|---|---|
| scholar_url | `string` | Scholar profile URL (or `demo`) | web/src/views/CollectView.tsx |
| intent | `string` | research focus + narrative goal | shared/types.ts (AppState.intent) |
| papers* | `Paper[]` {id,title,authors,venue,year,citations,abstract?} | retrieved metadata | shared/types.ts |
| paper_topics | `PaperTopics` {categories:{id,name}[], assignments:{paperId→categoryId}} | topic labels; v2 = user-renamed/moved | shared/types.ts |
| selected_papers* | `string[]` of paper ids | refers into papers | AppState.selectedPaperIds |
| framework | `'parallel'｜'linear'｜'coordinate'｜'circular'` | narrative structure | shared/types.ts |
| candidate_perspectives* | `Perspective[]` | contribution + clusters{theme,description,paperIds} | shared/types.ts |
| embeddings* | `number[][]` | vectors for candidates' texts and papers | server/tools/embed.ts |
| scores* | `CandidateScore[]` {coverage,coherence,distinctiveness,total} | per candidate | server/tools/ranking.ts |
| sparks* | `ScoredPerspective[]` (top 4) | shown as cards | web/src/views/TopDownView.tsx |
| topdown_perspective | `Perspective` with version history | picked + refined | AppState.topdown |
| locked_fields | `LockedFields` {contribution, clusters:{[id]:{theme,papers}}} | kept on regeneration | shared/types.ts |
| paper_grouping | `PaperGroup[]` {id,label?,paperIds} | user grouping | AppState.grouping |
| bottomup_perspective | `Perspective` with version history | from user groups | AppState.bottomup |
| slide_request | button click (`'confirm'`) | | PerspectiveEditor "Make slide" |
| illustration | SVG string | generated image | server/model.ts → generateIllustration |
| slide (1,2,3) | `Slide` {kind,title,contribution?,clusters?,narration?,illustrationSvg?} | editable preview | shared/types.ts |
| rationale_strategy | enum of strategies | | shared/types.ts |
| rationale | `string` | narration | AppState.rationale |
| rationale_confirmation | button click | | RationaleView |
| chosen_slides* | `string[]` slide ids | | ExportView |
| slide_deck | `.pptx` file | | server/tools/slides.ts |

## Transformations

| process | step | actor/op | implementation |
|---|---|---|---|
| 1 | fetch | tool_1 execute | `POST /api/papers/fetch` → `fetchScholarProfile()` server/tools/scholar.ts |
| 1 | topics | model_1 assign | `POST /api/papers/topics` → `assignPaperTopics()` server/steps.ts |
| 1 | rename/move | human modify | CollectView topic editor |
| 1 | pick | human select | CollectView checkboxes |
| 2 | framework | human specify | FrameworkPicker |
| 2 | candidates | model_1 generate~ | `generateCandidatePerspectives()` |
| 2 | embed | model_2 translate | `embedTexts()` server/tools/embed.ts (Claude as embedding model; semantic-axis vectors) |
| 2 | score | tool_2 evaluate | `scoreCandidates()` |
| 2 | top-4 | tool_2 select | `selectSparks()` (score + MMR diversity) |
| 2 | pick | human select | spark cards in TopDownView |
| 3/5 | edit | human modify | PerspectiveEditor (inline editing, drag/move papers) |
| 3/5 | lock | human specify | lock toggles in PerspectiveEditor |
| 3/5 | regen | model_1 modify~ | `POST /api/perspective/regenerate` → `regenerateUnlocked()`; loop back to v1 state, history kept |
| 4 | framework | human specify | FrameworkPicker |
| 4 | group | human assign | BottomUpView group board |
| 4 | suggest | model_1 generate~ | `generateBottomUpPerspective()` |
| 6/7 | confirm | human specify | "Make slide" button |
| 6/7 | image | model_3 generate~ | `generateIllustration()` (Claude writes SVG; sanitized) |
| 6/7 | compose | tool_3 compose | `composeSlide()` — slide record rendered as an editable preview |
| 8 | strategy | human specify | RationaleView strategy buttons |
| 8 | narrate | model_1 generate~ | `generateRationale()` |
| 8 | confirm | human specify | "Create rationale slide" |
| 8 | compose | tool_3 compose | `composeSlide()` |
| 9 | choose | human select | ExportView checkboxes |
| 9 | export | tool_3 compose | `POST /api/export` → `buildDeck()` pptxgenjs |

## Open choices and defaults

- No real embedding or image model available → both run through Claude CLI (embedding = vectors over semantic axes; image = SVG). Behind `callModel`.
- Layout: left step sidebar (Collect → Explore[Top-down | Bottom-up] → Rationale → Slides/Export).
- Rationale (process 8) only from the bottom-up perspective, as the expression states.
- Candidate count 8, sparks 4.
