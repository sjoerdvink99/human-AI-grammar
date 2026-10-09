# System X — Perspective Studio

![Screenshot of the rebuilt app](screenshot.webp)

Turns a researcher's publication list into a **research perspective** (the overarching story of their
work) and then into slides. Implemented from the Human-AI grammar design in [`design.json`](design.json).

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. All model steps
go through `claude -p --output-format json`.

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # serves dist/ + API on http://localhost:8787
```

Enter `demo` as the profile URL to use a bundled fictional profile (no network needed for fetching).
Google Scholar (`…/citations?user=…`), Semantic Scholar (`…/author/Name/123`) and DBLP (`…/pid/…`)
profile URLs are supported. Google Scholar may answer with a CAPTCHA; use one of the others then.

Environment: `MODEL_1`, `MODEL_2`, `MODEL_3` (CLI model aliases for the three model roles; defaults
`sonnet`, `haiku`, `sonnet`), `CLAUDE_BIN`, `PORT`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Design → code

The only provider boundary is `callModel()` / `callModelJson()` in `server/llm.ts`. Each model role
(`model_1`, `model_2`, `model_3`) has its own model alias and system prompt there.

| Process | Step | Implementation |
|---|---|---|
| 1 | `tool_1 execute` scholar_url + intent → papers* | `fetchPapers()` `server/scholar.ts`, `POST /api/fetch-papers` |
| 1 | `model_1 assign` → paper_topics_1 | `assignTopics()` `server/steps.ts`, `POST /api/assign-topics` |
| 1 | `human modify` → paper_topics_2 | topic rename/delete/add + per-paper tag toggles, `src/components/PapersView.tsx` |
| 1 | `human select` → selected_papers_1* | paper checkboxes / "Select topic", `PapersView.tsx` |
| 2 | `human specify` → framework_1 | framework buttons, `src/components/TopDownView.tsx` |
| 2 | `model_1 generate~` → candidate_perspectives_1* | `generateCandidates()` `server/steps.ts`, `POST /api/topdown/candidates` |
| 2 | `model_2 translate` → embeddings_1* | `embedTexts()` `server/steps.ts`, `POST /api/embed` |
| 2 | `tool_2 evaluate` → scores_1* | `scoreCandidates()` `src/analysis.ts` |
| 2 | `tool_2 select` → sparks_1* | `selectSparks()` `src/analysis.ts` |
| 2 | `human select` → topdown_perspective_1 | "Use this perspective" on a spark card, `TopDownView.tsx` |
| 3 / 5 | `human modify` → *_perspective_2 | field editors, `src/components/PerspectiveEditor.tsx` |
| 3 / 5 | `human specify` → locked_fields | lock toggles, `PerspectiveEditor.tsx` |
| 3 / 5 | `model_1 modify~` → back to *_perspective_1 (loop) | `refinePerspective()` `server/steps.ts`, `POST /api/refine`; versions kept in history |
| 4 | `human specify` → framework_2 | framework buttons, `src/components/BottomUpView.tsx` |
| 4 | `human assign` → paper_grouping_1 | drag-and-drop group board, `BottomUpView.tsx` |
| 4 | `model_1 generate~` → bottomup_perspective_1 | `generateBottomUp()` `server/steps.ts`, `POST /api/bottomup/generate` |
| 6 / 7 | `human specify` → slide_request | slide-kind buttons, `src/components/SlidesView.tsx` |
| 6 / 7 | `model_3 generate~` → illustration | `generateIllustration()` `server/steps.ts`, `POST /api/illustration` |
| 6 / 7 | `tool_3 compose` → slide_1 / slide_2 | `composeSlide()` `src/compose.ts` |
| 8 | `human specify` → rationale_strategy_1 | strategy buttons, `SlidesView.tsx` |
| 8 | `model_1 generate~` → rationale_1 | `generateRationale()` `server/steps.ts`, `POST /api/rationale` |
| 8 | `human specify` → rationale_confirmation_1 | Accept / Regenerate buttons, `SlidesView.tsx` |
| 8 | `tool_3 compose` → slide_3 | `composeRationaleSlide()` `src/compose.ts` |
| 9 | `human select` → chosen_slides_1* | checkboxes + ordering, `src/components/DeckView.tsx` |
| 9 | `tool_3 compose` → slide_deck_1 | `composeDeck()` `src/compose.ts` (present / download HTML) |

Representation types are in `shared/types.ts`; application state (named after the identifiers) is in
`src/project.ts`. See `PLAN.md` for the full mapping and `NOTES.md` for every decision the design left open.
