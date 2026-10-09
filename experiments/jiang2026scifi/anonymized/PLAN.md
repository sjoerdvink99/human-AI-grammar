# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Only the structure of four processes is given. Per the experiment instructions I take my own
recommended defaults instead of asking.

## Interpretation (chosen default)

**System X = a concept-map workbench for a tabular dataset.** The user builds a concept hierarchy
(graph) describing what a dataset is about, grows it with data-grounded and knowledge-grounded
model suggestions, and finally *operationalizes* concepts into computed features: a model writes
candidate code, a second model judges the candidates, and a tool executes the best one on the data.

- `r1` concept map (graph) — tree of concept nodes `{id, label, description, columns[]}`.
- `r2` dataset (tabular) — CSV uploaded by the user (a sample dataset is bundled).
- Process 1 — manual editing: add children (expand), rename/describe/delete/link columns (modify).
- Process 2 — "Suggest from data": suggestions grounded in matched table columns/rows.
- Process 3 — "Suggest from knowledge": suggestions grounded in model knowledge via keywords.
- Process 4 — "Operationalize": code candidates → evaluation → execution, looping in code.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 conceptMap | artifact graph | `ConceptMap {rootId, nodes: Record<id, ConceptNode>}`; versions r1_1 seed, r1_2 expanded, r1_3 modified | `src/shared/types.ts`, `src/client/state.ts` |
| r2 dataset | artifact tabular | `Dataset {name, columns[], rows[][]}` | `src/shared/types.ts` |
| r3 focusNode (r3_1 P2, r3_2 P3) | selection categorical | id of one node of r1 | `src/client/App.tsx` |
| r4 dataRequest | instruction record | `{count, kind: children/siblings, note}` | `src/shared/types.ts` |
| r5 nodeContext | artifact record | `{node, path[], children[], siblings[]}` | `src/shared/tools.ts` |
| r6 dataEvidence | artifact record | `{matchedColumns[{name, score, stats, samples}], sampleRows}` | `src/shared/tools.ts` |
| r7 dataFacets | artifact record | `{facets[{name, evidence, columns[]}]}` | `server/processes.ts` |
| r8 dataSuggestions | artifact record* | `{label, description, columns[], rationale}` | `server/processes.ts` |
| r9 knowledgeRequest | instruction record | `{count, kind, perspective}` | `src/shared/types.ts` |
| r10 keywords | artifact language* | short key terms | `server/processes.ts` |
| r11 expandedTerms | artifact language* | related terms/phrases | `server/processes.ts` |
| r12 knowledgeSuggestions | artifact record* | `{label, description, rationale}` | `server/processes.ts` |
| r13 targetNode | selection categorical | id of a node of r1_3 | `src/client/App.tsx` |
| r14 operationalizeRequest | instruction record | `{goal, outputType: number/category/boolean, candidates}` | `src/shared/types.ts` |
| r15 conceptSpec | artifact record | `{label, description, path, columns, childLabels}` | `src/shared/tools.ts` |
| r16 codeCandidates | artifact record* | `{title, approach, code}` (JS function body over `row`) | `server/processes.ts` |
| r17 codeEvaluation | evaluation record | `{scores[{index, validity, fidelity, comment}], bestIndex}` | `server/processes.ts` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| P1 | human expand | "+ child" on a node / add-child form | `src/client/components/ConceptMapView.tsx`, `NodeEditor.tsx` |
| P1 | human modify | edit label/description/linked columns, delete, re-parent | `NodeEditor.tsx` |
| P2 | human select | click node in map (r3_1) | `ConceptMapView.tsx` |
| P2 | human specify | request form (r4) | `panels/DataSuggestPanel.tsx` |
| P2 | tool match | `matchNodeContext(map, nodeId)` → r5 | `src/shared/tools.ts` |
| P2 | tool match | `matchDataEvidence(r5, dataset)` → r6 | `src/shared/tools.ts` |
| P2 | model_1 extract | `extractDataFacets(r5, r6, r4)` → r7 | `server/processes.ts` |
| P2 | model_1 generate ~ | `generateDataSuggestions(r7, r4)` → r8* | `server/processes.ts` |
| P2 | human modify | accept / edit / reject suggestions into map; loop | `panels/SuggestionList.tsx` |
| P3 | human select | click node (r3_2) | `ConceptMapView.tsx` |
| P3 | human specify | request form (r9) | `panels/KnowledgeSuggestPanel.tsx` |
| P3 | tool match | `matchNodeContext` → r5_2 | `src/shared/tools.ts` |
| P3 | model_1 extract | `extractKeywords(r5, r9)` → r10* | `server/processes.ts` |
| P3 | model_1 expand ~ | `expandKeywords(r10, r9)` → r11* | `server/processes.ts` |
| P3 | model_1 generate ~ | `generateKnowledgeSuggestions(r11, r9)` → r12* | `server/processes.ts` |
| P3 | human modify | accept / edit / reject; loop | `panels/SuggestionList.tsx` |
| P4 | human select | click node in finished map (r13) | `ConceptMapView.tsx` |
| P4 | human specify | request form (r14) | `panels/OperationalizePanel.tsx` |
| P4 | tool extract | `extractConceptSpec(map, nodeId)` → r15 | `src/shared/tools.ts` |
| P4 | model_1 generate ~ | `generateCodeCandidates(r15, r14)` → r16* | `server/processes.ts` |
| P4 | model_2 evaluate ~ | `evaluateCodeCandidates(r15, r14, r16)` → r17 | `server/processes.ts` |
| P4 | tool execute | `executeCandidate(code, dataset)` in `node:vm` with timeout; loop check in code: repeat rounds until execution succeeds and best score ≥ threshold, max 3 rounds; all rounds shown | `server/execute.ts`, `server/processes.ts` |

## Images
None in the design.

## Open choices and defaults
- Stack: Vite + React + TypeScript client, Express (tsx) server, one `npm run dev`.
- Model provider: local `claude -p --output-format json` with `CLAUDECODE` removed, behind `callModel()` in `server/llm.ts`.
- Validation: zod schemas for every model output; one retry on invalid JSON.
- Persistence: localStorage (map, dataset, version history); no database.
- Layout: left = concept map (SVG tidy tree, d3-hierarchy), right = tabbed panels (Edit, Suggest from data, Suggest from knowledge, Operationalize), bottom = dataset table.
- r1 versions: undo history snapshots; r1_2/r1_3 are not separate phases — P4 is available whenever the map has nodes.
- P4 execution needs the rows of r2; the tool reads them from app state (r2 is not a model input).
