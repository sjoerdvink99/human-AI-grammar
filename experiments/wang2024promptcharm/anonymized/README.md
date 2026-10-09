# Prompt Workbench ("System X")

![Screenshot of the rebuilt app](screenshot.webp)

An interactive text-to-image prompt workbench built from `design.json` (Human-AI grammar design, nine processes).
A rough idea is refined into a keyword prompt, turned into an illustration, and the user then sees where every
keyword landed in the image, explores alternative modifiers, borrows keywords from a prompt database, re-weights
keywords, edits regions, and compares versions.

All model steps run through the locally installed Claude Code CLI (`claude -p --output-format json`, with
`CLAUDECODE` removed from the environment) behind one function, `callModel()` in `server/llm.ts`. Images are SVG
illustrations drawn by the model; every SVG element is tagged with the keyword indices it depicts (`data-k`),
from which deterministic code computes per-keyword attention maps.

## Run

```bash
npm install
npm run build && npm start          # http://localhost:3001
# or, for development with hot reload:
npm run dev                          # http://localhost:5173 (API on 3001)
```

Optional: `CLAUDE_MODEL=sonnet` (all roles) or `MODEL_1=haiku MODEL_2=… MODEL_3=…` per model role.
`npm run seed` fills any database records in `data/prompts.json` that have no image yet.

Checks: `npm run typecheck`, `npm test` (unit tests for all deterministic tools),
`npx tsx scripts/e2e.ts` (headless walk-through of all nine processes against a running server; set
`CHROME_PATH` if Playwright's bundled browser isn't installed).

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `[model_1 modify]~` r1 → r2 | `server/models.ts` `refinePrompt`, `POST /api/refine` |
| 1, 5, 7 | `[model_2 generate]~` r2 → r3 + r4 | `server/models.ts` `generateImage`, `POST /api/generate` |
| 1, 5, 7 | `[tool_3 extract]` r3 → r5* + r6 | `src/lib/attention.ts` `extractAttention` |
| 1, 5, 7 | `[tool_1 translate]` r5* → r7 | `src/lib/attention.ts` `renderHeatmaps` |
| 1 | `[tool_1 compose]` → r8* | `src/lib/compose.ts` `composeRecord` (via `commit` in `src/App.tsx`) |
| 5, 7, 8 | `[tool_1 expand]` → back to the main state | `src/lib/compose.ts` `expandHistory` |
| 2 | `[tool_2 extract]` r9* → r10 | `server/tools.ts` `extractModifierTable`, `GET /api/modifiers` |
| 2 | `[tool_1 select]` r10 → r11* | `server/tools.ts` `selectTopModifiers` |
| 3 | `[human select]` r12 | keyword chips in `PromptPanel.tsx` / modifier chips in `ModifierPanel.tsx` |
| 3 | `[model_2 translate]` → r13 + r14* | `server/models.ts` `embedTerms`, `POST /api/explore` |
| 3 | `[tool_1 match]` → r15* + r16* | `server/tools.ts` `matchModifiers` |
| 3 | `[human select]` r17 + `[tool_1 modify]` | `ModifierPanel.tsx` → `applyKeyword` (`src/lib/prompt.ts`) |
| 4 | `[human specify]` r18* | search form in `GalleryPanel.tsx` |
| 4 | `[tool_1 match]` → r19* + r20* | `server/tools.ts` `searchDatabase`, `POST /api/search` |
| 4 | `[human select]` r21, `[tool_1 extract]` r22, `[human select]` r23*, `[tool_1 modify]` | `GalleryPanel.tsx`, `splitKeywords`, `applyKeyword` |
| 5 | `[human modify]` r2 → r2_2 | prompt textarea + Regenerate in `PromptPanel.tsx`; `regenerate` in `App.tsx` |
| 6 | `[human select]` r29, `[tool_1 extract]` r30 | `AttentionPanel.tsx` |
| 6 | `[tool_4 match]` → r31* | `src/lib/attention.ts` `matchOverlapping` |
| 6 | `[tool_1 translate]` → r32 | `src/lib/attention.ts` `renderOverlay` (shown in `ImageView.tsx`) |
| 7 | `[human select]` r33*, `[human specify]` r34 | `WeightPanel.tsx`; `reweight` in `App.tsx` |
| 8 | `[human select]` r40 (rectangle), `[human specify]` r41 | `ImageView.tsx` |
| 8 | `[model_3 modify]~` r3 → r3_2 | `server/models.ts` `editRegion`, `POST /api/edit` |
| 9 | `[human select]` r42*, `[tool_1 extract]` r43*/r44*/r45*, `[tool_1 compose]` r46 | `HistoryPanel.tsx`, `src/lib/compose.ts` `composeBoard` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
