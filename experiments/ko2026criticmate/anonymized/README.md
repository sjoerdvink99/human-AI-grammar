# System X — image description studio

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of `design.json` (Human-AI grammar). Upload an image, state a task, and
give guidelines. An **author model** (model_1) extracts elements and facts, generates insights and
composes description drafts. An **evaluator model** (model_2) builds criteria you can refine in a
loop, then scores the drafts, checks their grounding, revises them and produces a final scorecard.
You review and edit every intermediate result.

## Run

Requirements: Node ≥ 20 and a logged-in `claude` CLI on `PATH`.

```bash
npm install
npm run dev          # API on :8791, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8791
npm test             # vitest
npm run typecheck
```

Environment variables: `PORT`, `MODEL_1`, `MODEL_2` (passed to `claude --model`), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`.

All model calls go through `callModel()` in `server/llm.ts`. It runs
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment and
reads the image with the `Read` tool only. To change the provider, replace that one function.

## Design → code

| # | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[model_1 extract]` r1+r2+r3 → r4 elements | `extractElements` in `server/operations.ts`, triggered from `SetupStage` |
| 2 | `[human modify]` r4 | `ElementsStage` (`src/stages/AuthorStages.tsx`) |
| 3 | `[model_1 extract]` → r5 facts | `extractFacts` |
| 4 | `[human modify]` r5 | `FactsStage` |
| 5 | `[model_1 generate]~` → r6 insights | `generateInsights` |
| 6 | `[human modify]` r6 | `InsightsStage` |
| 7 | `[model_1 compose]~` → r7 drafts | `composeDrafts` |
| 8 | `[human modify]` r7 | `DraftsStage` |
| 9 | `[human specify]` r8 evaluation goal (r3 shown again) | `CriteriaStage` (`src/stages/CriteriaStage.tsx`) |
| 10 | `[model_2 compose]~` → r9 criteria | `composeCriteria` |
| 11 | `[human specify]` r10 feedback | `CriteriaStage` feedback field |
| 12 | `[model_2 modify]~` r9 → r9 (loop) | `refineCriteria`; rounds kept in `criteriaHistory`, any round can be restored |
| 13 | `[model_2 evaluate]~` → r11 scores | `evaluateDrafts` |
| 14 | `[human modify]` r11 | `ScoresStage` (`src/stages/EvaluatorStages.tsx`) |
| 15 | `[model_2 evaluate]~` → r12 grounding checks | `checkGrounding` |
| 16 | `[human modify]` r12 | `GroundingStage` |
| 17 | `[model_2 compose]~` → r13 revisions | `composeRevisions` |
| 18 | `[model_2 generate]~` → r14 final report | `finalReport`, run automatically after step 17 |
| 19 | `[human modify]` r14 | `FinalStage`, with JSON export |

Representation types are in `shared/schemas.ts` (zod). Deterministic validation of model output,
such as unique ids, dropping references to unknown ids, and requiring full draft × criterion
coverage, is in `shared/integrity.ts`.
