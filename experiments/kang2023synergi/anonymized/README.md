# System X — read · highlight · map · collect

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). You read documents from a local corpus and highlight passages.
The system turns the highlights you choose into a labeled concept map. You can look at the evidence for any concept,
collect concepts on your own board and edit it, and open the documents the board suggests. In those documents you can
highlight again.

## Run

```bash
npm install
npm start            # builds the frontend and serves everything on http://localhost:3001
# or, for development:
npm run dev          # API on :3001, Vite on http://localhost:5173
npm test             # vitest: deterministic tools
npm run typecheck
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the
environment). They go through one function, `callModel()` in `server/llm.ts`. `CLAUDE_MODEL` sets the model
(default `sonnet`) and `CLAUDE_BIN` sets the path to the binary.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `r1` → [human select] → `r2*` | `web/Reader.tsx` (select text → **Highlight**) |
| 2 | `r2*` → [human select] → `r3*` | checkboxes in `web/App.tsx` → **Explore** |
| 2 | [tool_6 extract] → `r4*` query terms | `extractTerms` in `server/corpusTool.ts` |
| 2 | [tool_1 execute] → `r5` term graph | `tool1_execute` in `server/pipeline.ts` |
| 2 | [model_1 translate] → `r6*` term weights | `model1_translate` in `server/models.ts` |
| 2 | [tool_2 execute] → `r7*` documents | `tool2_execute` (weighted BM25) |
| 2 | [tool_3 match] → `r8*` passages | `tool3_match` |
| 2 | [tool_4 extract] → `r9*` concepts | `tool4_extract` |
| 2 | [model_2 translate] → `r10*` relevance | `model2_translate` |
| 2 | [tool_5 select] → `r11*` + `r12*` | `tool5_select` |
| 2 | [tool_5 compose] → `r13_1` | `tool5_compose` (co-occurrence edges + modularity clusters) |
| 2 | [model_3 generate]~ → `r14*` labels | `model3_generate` (+ **Regenerate labels**, `/api/labels`) |
| 2 | [tool_5 compose] → `r13_2` | `tool5_composeLabels`; shown in `web/ConceptMap.tsx` |
| 3 | [human select] → `r15` | click a node in `ConceptMap.tsx` |
| 3 | [tool_6 select] → `r16*` evidence | `selectEvidence` in `corpusTool.ts`; evidence panel |
| 4 | [human select] → `r18*` | shift- or ⌘-click nodes in `ConceptMap.tsx` |
| 4 | [human compose] → `r17_2` | `addToBoard` in `App.tsx` |
| 4 | [tool_6 extract] → `r19*` | `extractBoardDocs` in `corpusTool.ts` |
| 5 | [human modify] → `r17_3` | `web/Board.tsx`: rename, add, delete, link, unlink, undo |
| 5 | [tool_6 extract] → back to `r17` + `r19` | the board-change effect in `App.tsx` reruns `extractBoardDocs` |
| 6 | [human select] → `r20` | click a document under "Documents for this board" |
| 6 | [tool_6 execute] → `r1_2` | `openDocument` in `corpusTool.ts` (`GET /api/documents/:id`) |
| 6 | [human select] → `r2_2*` | highlight in the reader again |

Process 2 streams each representation to the UI as NDJSON while it is produced. "How this map was made" shows r3–r14.
Earlier exploration rounds and board versions are kept: the round tabs and the board's **Undo**.
