# Code → Flowchart workspace

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar design "System X"). You paste a program.
Tools analyse it, a model proposes candidate flowcharts with scores, and a tool picks the best one.
You can then switch to another candidate, change the generation settings, group nodes using
tool-ranked subgraph suggestions, or split the program into parts by hand.

## Run

```bash
npm install
npm run dev        # Express API on :3001 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # serves dist/ and the API on :3001
```

Model steps call the locally installed Claude Code CLI (`claude -p --output-format json --json-schema …`),
started with `CLAUDECODE` removed from the environment. Every model call goes through
`callModel()` in `server/model.ts`. To use a different provider, replace that function.
Optional env vars: `CLAUDE_BIN`, `MODEL_NAME`, `PORT`.

Checks: `npm run typecheck`, `npm test` (vitest, deterministic tools), `npm run smoke` (one real model
call against a running server), `npm run e2e` (Playwright walk through all six processes; set `URL`).

## Design → code map

Representations (version suffix dropped) are typed in `src/shared/types.ts` and held in `src/state.ts`.

| Process | Transformation | Implementation |
|---|---|---|
| 1 | `(r1 code) → [tool_1 match] → (r2 language)` | `matchLanguage` — `src/shared/tools/analyze.ts` |
| 1 | `→ [tool_2 extract] → (r3 metrics)` | `extractMetrics` — `analyze.ts` |
| 1 | `→ [tool_3 assign] → (r4 complexity)` | `assignComplexity` — `analyze.ts`; runs automatically on code edits (`useAppState`) and is shown in `src/views/AnalysisPanel.tsx` |
| 2 | `r5_1 + r1 + r4 + r6 → [model generate]~ → (r7 candidates)* + (r8 scores)*` | `POST /api/generate` → `generateFlowcharts` (`server/generate.ts`) → `callModel` (`server/model.ts`); triggered by the Generate button in `src/views/CandidatesPanel.tsx` |
| 2 | `→ [tool_3 select] → r5_2` | `selectBest` — `src/shared/tools/graphEngine.ts`, applied in `CandidatesPanel.generate` |
| 3 | `r5_1 + r1 + r4 → [human decompose] → (r9 partGraph) + (r10 codeParts)*` | `src/views/DecomposeView.tsx` (Decompose mode) |
| 4 | `r5_2 + r7* + r8* → [human select] → r5_3` | "Use this flowchart" in `CandidatesPanel.tsx` |
| 5 | `r5_2 → [human select] → (r11 selected snippets)*` | node click / shift-click in `src/components/GraphView.tsx` + `App.tsx`; listed in `src/views/GroupPanel.tsx` |
| 5 | `→ [human specify] → (r12 groupQuery)` | query form in `GroupPanel.tsx` |
| 5 | `→ [tool_3 extract] → r13*` | `extractNeighborhoods` — `graphEngine.ts` |
| 5 | `→ [tool_3 compose] → r14*` | `composeSubgraphs` — `graphEngine.ts` |
| 5 | `→ [tool_3 evaluate] → r15*` | `evaluateSubgraphs` — `graphEngine.ts` |
| 5 | `→ [tool_3 rank] → r16*` | `rankSubgraphs` — `graphEngine.ts` |
| 5 | `→ [human select] → r17` | ranked list in `GroupPanel.tsx` (shown as a preview on the graph) |
| 5 | `→ [human modify] → r5_2` (loop) | "Collapse" → `collapseSubgraph` (`graphEngine.ts`); every round becomes a new entry in the version bar |
| 6 | `r5_2 + r6_1 → [human modify] → r6_2` | `src/views/ConfigPanel.tsx` |

See `PLAN.md` for the inferred meaning of each identifier and `NOTES.md` for every decision the design left open.
