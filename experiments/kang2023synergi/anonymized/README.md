# System X

A reading-driven literature exploration tool built from `design.json`
(Human-AI grammar design). You read a text, highlight passages, and the system
maps the related work around them into a hierarchy of named themes built from
how papers describe each other. You then compose themes into your own outline,
edit it, and open any paper from the outline to start the next round.

## Run

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
npm test           # unit tests (clustering, pipeline tools, outline ops)
npm run build      # typecheck + production build
```

You need the `claude` CLI on your PATH. Each model step runs `claude -p --output-format json`
with `CLAUDECODE` removed from the environment. Optional environment variables:
`MODEL` (default `sonnet`), `CLAUDE_BIN`, `S2_API_KEY`, `SOURCE=openalex` (skip Semantic Scholar), `PORT`.

Paper data comes from the Semantic Scholar Graph API (citation contexts included).
When that API rate-limits, the server switches to OpenAlex for 5 minutes. OpenAlex
has no citation contexts, so abstracts are used as snippets. API responses are cached in `.cache/`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `(r1_1) -> [human select] -> (r2_1)*` | `src/components/Reader.tsx` (select text → “Highlight”); docs loaded by `DocLoader.tsx` |
| 2 | `[human select] -> (r3_1)*` | checkboxes in `src/components/HighlightList.tsx` / click on a highlight |
| 2 | `[tool_6 extract] -> (r4_1: record)*` | `server/pipeline.ts extractSeeds` |
| 2 | `[tool_1 execute] -> (r5_1: graph)` | `buildGraph` |
| 2 | `[model_1 translate] -> (r6_1: numeric)*` | `scoreNodes` → `server/model.ts callModel` |
| 2 | `[tool_2 execute] -> (r7_1: record)*` | `retrievePapers` |
| 2 | `[tool_3 match] -> (r8_1: language)*` | `matchContexts` |
| 2 | `[tool_4 extract] -> (r9_1: record)*` | `extractSnippets` |
| 2 | `[model_2 translate] -> (r10_1: numeric)*` | `embedSnippets` → `callModel` |
| 2 | `[tool_5 select] -> (r11_1)* + (r12_1)*` | `filterSnippets` |
| 2 | `[tool_5 compose] -> (r13_1: graph)` | `server/cluster.ts buildClusterTree` |
| 2 | `[model_3 generate]~ -> (r14_1: label)*` | `labelClusters` → `callModel`; “Regenerate cluster names” (`/api/relabel`) |
| 2 | `[tool_5 compose] -> (r13_2)` | `applyLabels`; tree shown in `src/components/ClusterTree.tsx` |
| 3 | `[human select] -> (r15_1: selection graph)` | click a cluster name in `ClusterTree.tsx` |
| 3 | `[tool_6 select] -> (r16_1: record)*` | `collectLeaves` (`src/lib/outline.ts`), shown in `ClusterDetail.tsx` |
| 4 | `[human select] -> (r18_1: selection graph)*` | cluster checkboxes in `ClusterTree.tsx` |
| 4 | `[human compose] -> (r17_2: graph)` | “Add to outline” / drag a cluster onto the outline (`App.tsx composeChecked`, `Outline.tsx`, `composeIntoOutline`) |
| 4 | `[tool_6 extract] -> (r19_1: record)*` | `extractOutlinePapers`, shown in `OutlinePapers.tsx` |
| 5 | `[human modify] -> (r17_3)` | edit / move / indent / outdent / delete / add heading / drag in `Outline.tsx` |
| 5 | `[tool_6 extract]` (loop) | `extractOutlinePapers` re-runs on every outline change (`useMemo` in `App.tsx`) |
| 6 | `[human select] -> (r20_1: selection record)` | click a paper in `OutlinePapers.tsx` |
| 6 | `[tool_6 execute] -> (r1_2)` | `GET /api/paper/:id` (`server/index.ts`) loads it into the reader |
| 6 | `[human select] -> (r2_2)*` | same `Reader.tsx` on the new document |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
