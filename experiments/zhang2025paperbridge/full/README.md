# Narrative Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

Helps researchers turn their publication list into research narratives: retrieve and select papers, explore
top-down (AI-suggested) and bottom-up (your own groupings) narrative perspectives, refine them by locking components and
regenerating the rest, write a rationale, and export editable PowerPoint slides. Built from `design.json`
(Human-AI grammar design).

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. No API key needed.

```bash
npm install
npm run dev          # API on :8787 + Vite UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
```

Type `demo` as the Scholar URL to use a built-in fictional profile (useful when Google Scholar rate-limits scraping).

Env: `MODEL_1` (default `sonnet`), `MODEL_2` (default `haiku`), `MODEL_3` (default `sonnet`), `CLAUDE_BIN`, `PORT`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Model provider

Every model step goes through one function, `callModel()` in `server/model.ts`. It runs
`claude -p --output-format json --json-schema <schema> --tools ""` with `CLAUDECODE` removed from the environment, then
validates `structured_output` with zod (one retry). Swap providers by changing only that function.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 Collect & select | `[tool_1 execute]` | `fetchScholarProfile` — `server/tools/scholar.ts` (`POST /api/papers/fetch`) |
| | `[model_1 assign]` | `assignPaperTopics` — `server/steps.ts` (`POST /api/papers/topics`) |
| | `[human modify]` | topic rename / move / add — `web/src/views/CollectView.tsx` |
| | `[human select]` | paper checkboxes → `selectedPaperIds` — `CollectView.tsx` |
| 2 Top-down exploration | `[human specify]` framework | `web/src/components/FrameworkPicker.tsx` |
| | `[model_1 generate]~` | `generateCandidatePerspectives` — `server/steps.ts` |
| | `[model_2 translate]` | `embedTexts` — `server/tools/embed.ts` |
| | `[tool_2 evaluate]` | `scoreCandidates` — `server/tools/ranking.ts` |
| | `[tool_2 select]` | `selectSparks` (top 4, MMR) — `server/tools/ranking.ts` (all four streamed by `POST /api/topdown/explore`) |
| | `[human select]` | spark cards "Use this perspective" — `web/src/views/TopDownView.tsx` |
| 3 Refine top-down / 5 Refine bottom-up | `[human modify]` | inline editing + drag papers — `web/src/components/PerspectiveEditor.tsx` |
| | `[human specify]` locked_fields | 🔒 toggles — `PerspectiveEditor.tsx` |
| | `[model_1 modify]~` (loop) | `regenerateUnlocked` + `applyLocks` — `server/steps.ts`; history/revert — `commitRound` in `web/src/state.tsx` |
| 4 Bottom-up exploration | `[human specify]` framework | `FrameworkPicker.tsx` |
| | `[human assign]` paper_grouping | drag & drop group board — `web/src/views/BottomUpView.tsx` |
| | `[model_1 generate]~` | `generateBottomUpPerspective` — `server/steps.ts` |
| 6 / 7 Slide drafts | `[human specify]` slide_request | "Confirm → make slide" — `web/src/components/MakeSlide.tsx` |
| | `[model_3 generate]~` | `generateIllustration` — `server/steps.ts` (+ `sanitizeSvg`, `server/tools/svg.ts`) |
| | `[tool_3 compose]` | `composePerspectiveSlide` — `server/tools/slides.ts`; preview `web/src/components/SlidePreview.tsx` |
| 8 Rationale | `[human specify]` strategy | strategy buttons — `web/src/views/RationaleView.tsx` |
| | `[model_1 generate]~` | `generateRationale` — `server/steps.ts` |
| | `[human specify]` confirmation | "Confirm → create rationale slide" — `RationaleView.tsx` |
| | `[tool_3 compose]` | `composeRationaleSlide` — `server/tools/slides.ts` |
| 9 Export | `[human select]` chosen_slides | slide checkboxes — `web/src/views/SlidesView.tsx` |
| | `[tool_3 compose]` | `buildDeck` (pptxgenjs) — `server/tools/slides.ts` (`POST /api/export`) |

Representation types live in `shared/types.ts`; app state fields in `web/src/state.tsx` are named after the design
identifiers. Slide geometry shared by the preview and the .pptx is in `shared/slideLayout.ts`.
