# PLAN — implementing "System X" from design.json

The design has six processes and only opaque identifiers (`r1` … `r20`). It has no goal, description,
representation descriptions, references, or images. Every meaning below is **inferred from structure**
and taken as the default without waiting for confirmation (as instructed).

## Interpretation (recommended default)

A **reading-driven concept exploration tool** over a local document corpus:

1. The user reads a document (`r1`) and highlights passages (`r2`).
2. The user picks highlights to explore (`r3`); a pipeline of corpus tools and three model roles turns them into a
   labeled **concept map** (`r13`).
3. Clicking a concept shows the corpus evidence for it (`r16`).
4. The user drags/adds concepts into their own **board** (`r17`, a personal graph); the system derives a ranked list of
   documents for the board (`r19`).
5. Editing the board (rename, delete, connect, disconnect) re-derives the document list (loop).
6. Opening a document from that list loads it into the reader (`r1_2`) where highlighting continues (`r2_2`).

## Representations

| id | grammar type | contents (inferred) | code |
|---|---|---|---|
| r1 | artifact language | the document being read `{id,title,text}` | `shared/types.ts Document`, `web/Reader.tsx` |
| r2 | selection language* | highlights: `{id, docId, start, end, text}` | `Highlight`, `web/Reader.tsx` |
| r3 | selection language* | the highlights chosen as focus for exploration | `focus` state in `web/App.tsx` |
| r4 | artifact record* | query terms `{term, weight(tf-idf), highlightIds}` | `server/corpusTool.ts extractTerms` (tool_6) |
| r5 | artifact graph | term co-occurrence graph (query terms + neighbours) | `server/pipeline.ts tool1_execute` |
| r6 | artifact numeric* | per-node interest weights 0–1 | `server/models.ts model1_translate` |
| r7 | artifact record* | retrieved documents `{docId, score}` (weighted BM25) | `tool2_execute` |
| r8 | artifact language* | matched passages (sentences windows) | `tool3_match` |
| r9 | artifact record* | concept candidates `{concept, passageIds, docIds, freq}` | `tool4_extract` |
| r10 | artifact numeric* | relevance of each concept to `r3`, 0–1 | `model2_translate` |
| r11 / r12 | record* / numeric* | top concepts and their scores | `tool5_select` |
| r13_1 | artifact graph | concept graph: nodes, co-occurrence edges, clusters | `tool5_compose` |
| r14 | label language* | one theme label per cluster (generated) | `model3_generate` |
| r13_2 | artifact graph | concept map with cluster labels | `tool5_composeLabels`, `web/ConceptMap.tsx` |
| r15 | selection graph | the clicked concept node | `web/ConceptMap.tsx` |
| r16 | artifact record* | evidence: passages containing the concept `{docId,title,snippet}` | `corpusTool.selectEvidence` (tool_6) |
| r17 | artifact graph | the user's board (nodes + links), versions kept for undo | `web/Board.tsx`, `board` history |
| r18 | selection graph* | nodes multi-selected on the concept map | `web/ConceptMap.tsx` |
| r19 | artifact record* | documents recommended for the board `{docId,title,score,matched}` | `corpusTool.extractBoardDocs` (tool_6) |
| r20 | selection record | the chosen document record | `web/Board.tsx` |

## Transformations in process order

| process | actor op | implementation |
|---|---|---|
| 1 | human select | text selection in reader → "Highlight" |
| 2 | human select | checkboxes on highlights → "Explore" |
| 2 | tool_6 extract | `extractTerms` |
| 2 | tool_1 execute | `tool1_execute` co-occurrence query |
| 2 | model_1 translate | `model1_translate` (Claude CLI, JSON) |
| 2 | tool_2 execute | `tool2_execute` weighted BM25 |
| 2 | tool_3 match | `tool3_match` passage matching |
| 2 | tool_4 extract | `tool4_extract` n-gram concept extraction |
| 2 | model_2 translate | `model2_translate` (Claude CLI, JSON) |
| 2 | tool_5 select | `tool5_select` top-K |
| 2 | tool_5 compose | `tool5_compose` graph + label propagation clusters |
| 2 | model_3 generate ~ | `model3_generate` cluster labels (Claude CLI), regenerate button |
| 2 | tool_5 compose | `tool5_composeLabels` |
| 3 | human select | click node in concept map |
| 3 | tool_6 select | `selectEvidence` → evidence panel |
| 4 | human select | shift-click nodes on concept map |
| 4 | human compose | "Add to board" |
| 4 | tool_6 extract | `extractBoardDocs` |
| 5 | human modify | rename / delete / link / unlink on board |
| 5 | tool_6 extract | `extractBoardDocs` re-run after every edit (loop) |
| 6 | human select | click document in board's list |
| 6 | tool_6 execute | `openDocument` → reader |
| 6 | human select | highlighting again in reader |

## Open choices (defaults taken)

- Stack: TypeScript, Express backend (`tsx`), React + Vite frontend, d3-force for graph layout, vitest.
- Model provider: Claude Code CLI behind `callModel()` in `server/llm.ts`.
- Corpus: a bundled seed corpus of short original documents on one theme (urban ecology & climate), plus
  "Add document" to paste more. In-memory index, persisted to `data/corpus.json`.
- Persistence: highlights and board in browser localStorage.
- Layout: three columns — reader | concept map + evidence | board + documents.
