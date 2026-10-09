# Concept Studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in [`design.json`](design.json) ("System X").
You search for inspiration sources and the model labels them. You curate the labels and select sources.
From there you reach a concept in one of two ways: explore many model ideas filtered for diversity, or direct a single concept from attributes you assign. You then refine it, make visuals of it, and compose a final board.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. No API key is needed.

```bash
npm install
npm run build      # type-check + build the client
npm start          # http://localhost:3001  (API + built client)
# or during development:
npm run dev        # API on :3001, Vite client on :5173 (proxied)
npm test           # vitest for the deterministic tool steps
```

Optional env vars: `MODEL_1`, `MODEL_2`, `MODEL_3` (a `--model` per design model role), `CLAUDE_BIN`, `PORT`.

All model steps go through a single function, `callModel()` in [`server/provider.ts`](server/provider.ts). It spawns
`claude -p --output-format json --json-schema <schema> --tools "" --system-prompt …` with `CLAUDECODE` removed from the
environment, then validates the structured output with zod (one automatic regeneration on failure). To swap providers, replace that function.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `(r1) + (r2)` query and brief | `src/components/SourcesView.tsx` |
| 1 | `[tool_1 execute]` → r3* | `server/tools.ts searchSources` (Wikipedia API, offline corpus fallback in `server/corpus.ts`) · `POST /api/search` |
| 1 | `[model_1 assign]` → r4_1 | `server/model.ts assignLabels` · `POST /api/labels` |
| 1 | `[human modify]` r4_1 → r4_2 | editable theme/keywords/relevance cells, "edited" badge (`SourcesView`) |
| 1 | `[human select]` → r5* | row checkboxes + "Use selected sources" (`SourcesView`) |
| 2 | `[human specify]` r6_1 | concept-type buttons (`ExploreView`) |
| 2 | `[model_1 generate]~` → r7* | `server/model.ts generateIdeas` · `POST /api/ideas/generate` |
| 2 | `[model_2 translate]` → r8* | `server/model.ts translateIdeas` (separate system prompt) · `POST /api/ideas/translate` |
| 2 | `[tool_2 evaluate]` → r9* | `server/tools.ts evaluateIdeas` · `POST /api/ideas/evaluate` |
| 2 | `[tool_2 select]` → r10* | `server/tools.ts selectDiverse` (same endpoint) |
| 2 | `[human select]` → r11 | "Choose this idea" on shortlist cards (`ExploreView`) |
| 3 | `[human modify]` r11_1 → r11_2 | direct field editing + "Save my edits" (`src/components/RefineEditor.tsx`) |
| 3 | `[human specify]` r12 | Focus / Direction / Keep-unchanged form (`RefineEditor`) |
| 3 | `[model_1 modify]~` → r11 (loop) | `server/model.ts refineIdea` · `POST /api/refine/idea`; proposal → Accept/Discard/Regenerate; version history with Restore |
| 4 | `[human specify]` r6_2 | concept-type buttons (`DirectView`) |
| 4 | `[human assign]` r13 | attribute form: audience, tone, key message, must include (`DirectView`) |
| 4 | `[model_1 generate]~` → r14 | `server/model.ts generateConcept` · `POST /api/concept` |
| 5 | refine loop on r14 | `RefineEditor` + `server/model.ts refineConcept` · `POST /api/refine/concept` |
| 6 | `[human specify]` r15_1 | style buttons, "Idea card" panel (`VisualizeView`) |
| 6 | `[model_3 generate]~` → r16_1 | `server/model.ts generateIllustration` (SVG, sanitised by `server/svg.ts`) · `POST /api/illustration` |
| 6 | `[tool_3 compose]` → r17_1 | `server/compose.ts composeCard` · `POST /api/compose/card` |
| 7 | same as 6 on r14 → r17_2 | "Concept card" panel (`VisualizeView`) |
| 8 | `[human specify]` r18 | copy-format buttons, "Copy card" panel (`VisualizeView`) |
| 8 | `[model_1 generate]~` → r19 | `server/model.ts generateCopy` · `POST /api/copy` |
| 8 | `[human specify]` r20 | layout buttons (`VisualizeView`) |
| 8 | `[tool_3 compose]` → r17_3 | `server/compose.ts composeCopyCard` · `POST /api/compose/copy` |
| 9 | `[human select]` r21* | visual gallery toggles (`src/components/BoardView.tsx`) |
| 9 | `[tool_3 compose]` → r22 | `server/compose.ts composeBoard` · `POST /api/compose/board`; SVG/PNG download |

Representation types live in [`shared/types.ts`](shared/types.ts). Client state, named after the identifiers, is in [`src/state.ts`](src/state.ts). See [PLAN.md](PLAN.md) for the full tables and [NOTES.md](NOTES.md) for the decisions the design left open.
