# PLAN — System X

The design has no goal, description, representation descriptions, references or images. Everything below
that is not in the five expressions is inferred and marked as such; defaults were taken without waiting
for confirmation (per the experiment instructions).

**Inferred purpose:** turn a transcript (e.g. a lecture or interview) into a curated concept
knowledge graph, then derive question prompts from it — single prompts per relation, dyads of prompts,
and scaffolding prompt sequences along traversal paths of the graph.

## Stack (default chosen)

- Vite + React + TypeScript frontend, Express (TypeScript, run with `tsx`) backend.
- Model steps: one function `callModel()` in `server/model.ts` that shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Outputs are validated
  JSON (zod).
- Graph view: SVG with `d3-force` layout.
- Persistence: browser `localStorage` (single workspace), with JSON export/import.
- Tests: vitest for the deterministic tools.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| transcript | `string` | the pasted / uploaded transcript text | `src/types.ts`, `src/App.tsx` |
| candidate_entities | `CandidateEntity[]` | concept name, short definition, transcript quote | `src/types.ts` |
| candidate_relations | `CandidateGraph` | edges `{source, target, label, evidence}` between candidate entity names extracted from the transcript | `src/types.ts` |
| initial_entities | `string[]` | ids of candidate entities ticked by the user | `src/components/ExtractPanel.tsx` |
| knowledge_graph | `KnowledgeGraph` | nodes `{id, name, description, note}` + edges `{id, source, target, relationClass, prompt, note}` | `src/types.ts` |
| entity_suggestions | `Suggestion[]` | candidate entities not in the KG, ranked by a match score | `src/tools/tool1.ts` |
| selected_entity | `string` | candidate entity id the user picked | `src/components/EntityPanel.tsx` |
| source_entity | `string` | KG node id clicked in the graph | `src/components/RelationPanel.tsx` |
| related_entities | `RelatedEntity[]` | KG nodes related to the source in candidate_relations / transcript | `src/tools/tool1.ts` |
| entity_pair | `{source, target}` | source + chosen related entity | `src/components/RelationPanel.tsx` |
| recommended_classes | `RecommendedClass[]` | relation classes from the fixed set with confidence + rationale | `server/model2.ts` |
| relation_class | `RelationClass` | one value of the fixed set `RELATION_CLASSES` | `src/types.ts` |
| prompt_preview | `string` | template question for the pair + class | `src/tools/tool2.ts` |
| annotation | `{kind:'node'|'edge', id}` | the graph element selected for editing | `src/components/AnnotatePanel.tsx` |
| traversal_paths | `Path[]` | node/edge sequences from graph traversal | `src/tools/tool2.ts` |
| single_prompts | `SinglePrompt[]` | one question per edge | `src/tools/tool2.ts` |
| prompt_dyads | `PromptDyad[]` | two consecutive single prompts on a path | `src/tools/tool2.ts` |
| scaffolding_prompts | `ScaffoldingPrompt[]` | ordered sequence of prompts along a full path, built from dyads | `src/tools/tool2.ts` |

## Transformations

| process | actor op | implementation | file |
| --- | --- | --- | --- |
| 1 | model_1 extract ~ | `extractCandidates()` → POST `/api/extract` | `server/model1.ts` |
| 1 | human select | checklist of candidate entities | `src/components/ExtractPanel.tsx` |
| 1 | tool_1 compose | `composeGraph()` | `src/tools/tool1.ts` |
| 2 | tool_1 match | `matchEntitySuggestions()` | `src/tools/tool1.ts` |
| 2 | human select | click a suggestion | `src/components/EntityPanel.tsx` |
| 2 | tool_1 modify | `addEntity()` | `src/tools/tool1.ts` |
| 3 | human select | click a node in the graph (relation mode) | `src/components/GraphView.tsx`, `RelationPanel.tsx` |
| 3 | tool_1 match | `matchRelatedEntities()` | `src/tools/tool1.ts` |
| 3 | human select | click a related entity | `RelationPanel.tsx` |
| 3 | model_2 assign | `recommendClasses()` → POST `/api/recommend-classes` | `server/model2.ts` |
| 3 | human assign | class buttons | `RelationPanel.tsx` |
| 3 | tool_2 generate | `generatePrompt()` (template) | `src/tools/tool2.ts` |
| 3 | tool_1 modify | `addRelation()` | `src/tools/tool1.ts` |
| 4 | human select | click node/edge (edit mode) | `GraphView.tsx`, `AnnotatePanel.tsx` |
| 4 | human modify | edit form: rename, description, note, class, delete | `AnnotatePanel.tsx`, `tool1.ts` (`updateNode` etc.) |
| 5 | tool_2 select | `selectTraversalPaths()` | `src/tools/tool2.ts` |
| 5 | tool_2 generate | `generateSinglePrompts()` | `src/tools/tool2.ts` |
| 5 | tool_2 compose | `composeDyads()` | `src/tools/tool2.ts` |
| 5 | tool_2 compose | `composeScaffolding()` | `src/tools/tool2.ts` |

Loops (processes 2, 3, 4) return to the same knowledge graph state; the panels stay open so the user
can repeat. Process 5 runs on a "Generate prompts" button.

## Open choices and defaults

- Layout: left column transcript, centre graph, right column mode tabs (Extract / Entities / Relations / Edit / Prompts).
- Relation classes (fixed set, inferred): is-a, part-of, causes, enables, requires, example-of, contrasts-with, used-for, property-of, related-to.
- Initial knowledge graph: selected entities as nodes only; relations are added via process 3.
- No images in the design.
