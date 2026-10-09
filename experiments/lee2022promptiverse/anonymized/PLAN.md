# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Every identifier is opaque (`r1`…`r18`). The plan below gives each one an inferred meaning that is
consistent with its role, medium, and the five processes. Per the experiment instructions, the
recommended defaults are taken without waiting for confirmation.

## Inferred application

**Concept-map builder for a source text.** The user pastes a document (r1). A model extracts the key
concepts (r2*) and a reference concept graph (r3). The user picks concepts to seed their own concept
map (r5). The map is grown by adding suggested concepts (process 2), by linking concepts with
model-suggested relation labels (process 3), and by direct editing (process 4). Finally the map is
deterministically turned into text: paths → sentences → paragraphs → sections (process 5).

## Representations

| id | type | inferred contents | file |
| --- | --- | --- | --- |
| r1 | artifact language | source document text | `src/shared/types.ts` (`SourceDoc`), `src/client/App.tsx` |
| r2* | artifact language* | extracted key concepts (short noun phrases) | `Concept[]` (`string[]`) |
| r3 | artifact graph | reference concept graph extracted from r1 (nodes = r2, typed edges) | `ConceptGraph` |
| r4* | selection language* | concepts ticked by the user to seed the map | `string[]` |
| r5 | artifact graph | the user's concept map | `ConceptGraph` |
| r6* | selection language* | r2 concepts not yet in r5, ranked as suggestions | `Suggestion[]` |
| r7 | selection language | the suggestion the user picks | `string` |
| r8 | selection graph | the node in r5 the user wants to link from | `string` (node id) |
| r9* | selection graph* | candidate link targets (source→target pairs) | `LinkCandidate[]` |
| r10 | selection graph | the chosen link (source→target) | `LinkCandidate` |
| r11* | label categorical* | model-suggested relation labels (from fixed set) | `Relation[]` |
| r12 | label categorical | the relation label the user assigns | `Relation` |
| r13 | artifact language | proposition sentence realised from r10 + r12 | `string` |
| r14 | selection graph | node or edge selected for editing | `{kind,id}` |
| r15* | selection graph* | traversal chains through r5 | `Chain[]` |
| r16* | artifact language* | one sentence per edge in each chain | `Sentence[]` |
| r17* | artifact language* | paragraphs (one per chain) | `Paragraph[]` |
| r18* | artifact language* | sections (one per connected component) | `Section[]` |

Fixed relation set (categorical): is a, part of, causes, leads to, requires, enables, contrasts with,
example of, characterized by, related to.

## Transformations

| process | step | actor op | implementation | file |
| --- | --- | --- | --- | --- |
| 1 | r1 → r2*, r3 | model_1 extract | `POST /api/extract` → `extractConcepts()` | `server/steps.ts` |
| 1 | → r4* | human select | checkbox list of concepts | `src/client/components/ConceptPanel.tsx` |
| 1 | → r5 | tool_1 compose | `composeMap(r3, r4)` (induced subgraph) | `src/shared/tool1.ts` |
| 2 | r2*, r5 → r6* | tool_1 match | `matchSuggestions(r2, r5)` | `src/shared/tool1.ts` |
| 2 | → r7 | human select | click a suggestion | `SuggestionPanel.tsx` |
| 2 | → r5 | tool_1 modify | `addConcept(r5, r7)` | `src/shared/tool1.ts` |
| 3 | → r8 | human select | click node in map (Link mode) | `GraphView.tsx` |
| 3 | → r9* | tool_1 match | `matchLinkTargets(r1, r3, r5, r8)` | `src/shared/tool1.ts` |
| 3 | → r10 | human select | click candidate | `LinkPanel.tsx` |
| 3 | → r11* | model_2 assign | `POST /api/assign` → `assignRelations()` | `server/steps.ts` |
| 3 | → r12 | human assign | relation chips | `LinkPanel.tsx` |
| 3 | → r13 | tool_2 generate | `realizeProposition(a, rel, b)` | `src/shared/tool2.ts` |
| 3 | → r5 | tool_1 modify | `addLink(r5, r10, r12, r13)` | `src/shared/tool1.ts` |
| 4 | → r14 | human select | click node/edge (Edit mode) | `GraphView.tsx` |
| 4 | → r5 | human modify | inspector: rename, delete, edit label/proposition | `Inspector.tsx` |
| 5 | r5 → r15* | tool_2 select | `selectChains(r5)` | `src/shared/tool2.ts` |
| 5 | → r16* | tool_2 generate | `generateSentences(r5, r15)` | `src/shared/tool2.ts` |
| 5 | → r17* | tool_2 compose | `composeParagraphs(r16)` | `src/shared/tool2.ts` |
| 5 | → r18* | tool_2 compose | `composeSections(r5, r17)` | `src/shared/tool2.ts` |

## Open choices and defaults taken

- Stack: Node 20, Express backend (TypeScript via tsx), React + Vite frontend, Cytoscape.js for graphs, Vitest for tests.
- Model provider: local `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed, behind `callModel()` in `server/model.ts`.
- Persistence: browser localStorage (single workspace); no database.
- Layout: three columns — left: document + concepts + suggestions; centre: user map (r5); right: reference graph (r3) and link/edit panel; process 5 output in a bottom "Text" drawer.
- Images: none in the design.
