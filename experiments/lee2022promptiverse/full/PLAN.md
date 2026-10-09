# PLAN — System X (knowledge-graph authoring + scaffolding prompt generation)

Design: `design.json` (5 processes, no references, no images).

## Stack (repository was empty — recommended default taken)

- Frontend: Vite + React + TypeScript, graph drawn in SVG with `d3-force` layout.
- Backend: Node + Express (TypeScript via `tsx`). Only the two **model** steps run on the server.
- Model provider: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env),
  wrapped in one function `callModel()` in `server/llm.ts`.
- Deterministic tools (`tool_1`, `tool_2`) are pure TypeScript in `shared/` so they are unit-testable (vitest)
  and run in the browser.
- Persistence: browser `localStorage` autosave + JSON export/import of the project.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| transcript | `string` | lecture transcript text (pasted / sample) | `shared/types.ts` (`Project.transcript`) |
| candidate_entities | `CandidateEntity[]` `{id,label,sentences[]}` | concepts model_1 extracted, validated to occur verbatim in transcript; sentence indices computed by code | `shared/types.ts` |
| candidate_relations | `CandidateRelations {links:{source,target}[]}` | model_1 extracted links between candidate entities (graph) | `shared/types.ts` |
| initial_entities | `string[]` | the (five) concepts highlighted in the transcript | UI state `App.tsx` |
| knowledge_graph | `KnowledgeGraph {nodes:{id,label,sentences}[], edges:{id,source,target,relation}[]}` | concepts linked by typed relations | `shared/types.ts` |
| entity_suggestions | `CandidateEntity[]` | candidates co-occurring in a sentence with annotated nodes | computed in `shared/tool1.ts` |
| selected_entity | `CandidateEntity` | suggestion the designer clicks | UI |
| source_entity | node id | clicked node | UI |
| related_entities | `RelatedEntity[]` | ranked nodes possibly related to source | `shared/tool1.ts` |
| entity_pair | `{source,target}` | two connected concepts | UI |
| recommended_classes | `{relation,score}[]` (3) | top-3 relation classes from fixed set | `server/model2Classify.ts` |
| relation_class | `RelationClass` | one of fixed set of 8 classes | `shared/relations.ts` |
| prompt_preview | `SinglePrompt` | example question generated from new triplet | `shared/tool2.ts` |
| annotation | `{kind:'node'|'edge', id}` | existing concept/relation selected for editing | UI |
| traversal_paths | `TraversalPath[]` | 2-edge paths labelled with a learning pattern | `shared/tool2.ts` |
| single_prompts | `SinglePrompt[]` | template questions from triplets, eliciting head / tail / relation | `shared/tool2.ts` |
| prompt_dyads | `PromptDyad[]` | two linked questions, the answer of the first feeds the second | `shared/tool2.ts` |
| scaffolding_prompts | `ScaffoldingPrompt[]` | multi-turn sequences (opener → dyad → synthesis), varying provided/elicited elements | `shared/tool2.ts` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | [model_1 extract] | `extractKnowledge()` via `POST /api/extract` | `server/model1Extract.ts` |
| 1 | [human select] | click candidate spans / highlight text in transcript | `src/components/TranscriptView.tsx`, `src/panels/InitializePanel.tsx` |
| 1 | [tool_1 compose] | `composeInitialGraph()` | `shared/tool1.ts` |
| 2 | [tool_1 match] | `matchEntitySuggestions()` (recomputed whenever graph changes) | `shared/tool1.ts` |
| 2 | [human select] | click a suggestion (list or transcript) | `src/panels/EntitiesPanel.tsx` |
| 2 | [tool_1 modify] | `addEntity()` → loop | `shared/tool1.ts` |
| 3 | [human select] | click a node in graph → source_entity | `src/components/GraphView.tsx` |
| 3 | [tool_1 match] | `matchRelatedEntities()` | `shared/tool1.ts` |
| 3 | [human select] | pick a related entity (list or graph click) → entity_pair | `src/panels/RelationsPanel.tsx` |
| 3 | [model_2 assign] | `classifyRelation()` via `POST /api/classify` | `server/model2Classify.ts` |
| 3 | [human assign] | class buttons (top-3 + "other") | `RelationsPanel.tsx` |
| 3 | [tool_2 generate] | `generatePromptPreview()` | `shared/tool2.ts` |
| 3 | [tool_1 modify] | "Confirm" → `addRelation()` → loop | `shared/tool1.ts` |
| 4 | [human select] | click node/edge in graph or highlighted entity in transcript | `GraphView.tsx`, `TranscriptView.tsx` |
| 4 | [human modify] | rename / change class / reverse / delete | `src/panels/RevisePanel.tsx` + `shared/tool1.ts` edit ops |
| 5 | [tool_2 select] | `traverseGraph()` | `shared/tool2.ts` |
| 5 | [tool_2 generate] | `generateSinglePrompts()` | `shared/tool2.ts` |
| 5 | [tool_2 compose] | `composeDyads()` | `shared/tool2.ts` |
| 5 | [tool_2 compose] | `composeScaffolds()` | `shared/tool2.ts` |

## Images
None in the design.

## Open choices (defaults taken)
- Layout: three columns — transcript (left), graph (center), mode panel (right); process 5 in the right panel expanded to a wide results view.
- Relation class set: 8 classes, each mapped to a learning pattern (see `shared/relations.ts`).
- Initial entity count: exactly 5 (or all candidates if fewer than 5).
- Process 2 trigger: suggestions appear once the graph exists; "Done with entities" moves to relations, but the mode can be revisited.
- No new steps are added to the design.
