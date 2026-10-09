# System X — judge criteria workbench

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). You define evaluation criteria, test responses and
expected labels. An LLM judge evaluates the responses, a positional-bias check runs again with the
option order (or A/B order) reversed, and the results are compared with what you expected. You
then refine the criteria and run another round. Criteria can be exported as JSON and run in bulk
over a CSV.

## Run

Needs Node 20+ and a logged-in `claude` CLI (Claude Code) on `PATH`.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm test           # unit tests for the deterministic tool steps
```

Environment: `MODEL_CONCURRENCY` (default 6 parallel CLI calls), `CLAUDE_BIN`, `PORT`.

## Design → code

All model calls go through `callModel()` in `server/llm.ts`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed. Swap that function to change provider.

### Process 1 — Direct assessment (`web/DirectMode.tsx`, `server/pipeline.ts#runDirect`)

| Step | Code |
| --- | --- |
| `[human specify]` context + criteria | criteria editor, `ContextEditor` (`web/components.tsx`) |
| `[human assign]` direct_expected | "Expected" option chips per response |
| `[human select]` direct_evaluator | `EvaluatorSelect` |
| `[tool compose]` → direct_requests | `composeDirectRequests` (`shared/tools.ts`) |
| `[model generate]~` → direct_assessments | `generateDirectAssessment` (`server/models.ts`) |
| `[model extract]~` → direct_explanations | `extractExplanation` |
| `[model evaluate]` → direct_scores | `scoreDirectOptions` |
| `[tool select]` → direct_judgments | `selectJudgment` |
| `[tool modify]` → direct_reordered_requests | `reorderDirectRequests` |
| `[model generate]~` → direct_reordered_assessments | `generateDirectAssessment` |
| `[model evaluate]` → direct_reordered_scores | `scoreDirectOptions` |
| `[tool select]` → direct_reordered_judgments | `selectJudgment` |
| `[tool evaluate]` → direct_results | `evaluateDirect` |
| `[human modify]` (loop) | edit inputs, "Evaluate again"; rounds history with View / Restore inputs |

### Process 2 — Pairwise comparison (`web/PairwiseMode.tsx`, `runPairwise`)

Same shape: `composePairwiseRequests`, `generatePairwiseAssessment`, `extractExplanation`,
`scorePair`, `selectPairWinner`, `reversePairwiseRequests` (tool modify: swap A/B),
`evaluatePairwise` (ranks by win count vs expected ranks). Expected ranks are assigned with
rank chips per response.

### Processes 3 and 4 — Bulk (`web/Bulk.tsx`, `server/bulk.ts`)

| Step | Code |
| --- | --- |
| `[tool translate]` criteria → criteria_json | `translateCriteria` (`shared/tools.ts`), shown and downloadable |
| `[tool execute]` → bulk results | `executeBulk` (`server/bulk.ts`), `POST /api/bulk/execute`, results table + CSV download |

### Process 5 — Examples (`web/Examples.tsx`, `server/examples.ts`)

| Step | Code |
| --- | --- |
| `[human select]` example case | example cards |
| `[tool extract]` → criteria + responses | `extractExample` (`shared/tools.ts`), loaded into the matching mode |
