# PLAN — Concept-steered topic modeling workspace ("System X")

Design: `design.json` (6 processes, no references, no images).
Per the experiment's instructions, the recommended default is taken for every open choice below without waiting for confirmation.

## Stack (empty repo → minimal stack)

| Part | Choice |
| --- | --- |
| Backend | Node 20 + Express + TypeScript (run with `tsx`) — `server/` |
| Frontend | React 18 + Vite + TypeScript + D3 (zoom, hull, lasso) — `web/` |
| Model provider | Local Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed from env), behind `callModel()` in `server/model/provider.ts` |
| Persistence | Single-user workspace held in server memory, saved to `data/workspace.json` after every change |
| Tests | Vitest for the deterministic tools (text, linear algebra, projection, edits, recommender) |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| documents | `Doc[]` `{id,title,text,tokens}` | corpus text | `server/types.ts`, `data/sample_corpus.json` |
| word_embeddings | `Map<string, Float64Array>` | pretrained vectors: GloVe-format file if `EMBEDDINGS_PATH` set, else corpus-trained PPMI+SVD vectors (50-d) | `server/tools/embeddings.ts` |
| corpus_keywords | `Keyword[]` `{word,score,df}` | TF-IDF keywords of the corpus | `server/tools/text.ts` |
| seed_concepts | `SeedConcept[]` `{name,seeds[]}` | model_1 output, validated: seeds ∈ corpus_keywords, unique across concepts, ≥2 per concept | `server/model/seedConcepts.ts` |
| concept_vectors | `ConceptVector[]` `{name,words[{word,sim}],centroid}` | seeds + embedding neighbours | `server/tools/expand.ts` |
| descriptor_scores | `Record<word,number>` in [0,1] | descriptiveness of each keyword | `server/tools/text.ts` |
| word_positions | `Record<word,{x,y}>` | concept-anchored 2-D projection | `server/tools/projection.ts` |
| concept_hierarchy | `ConceptNode[]` `{id,name,parentId,words[],color}` | tree of concepts, each a word cluster | `server/tools/concepts.ts` |
| weighted_keywords | `WeightedKeyword[]` `{word,weight,conceptId}` | steering weights | `server/tools/weights.ts` |
| topic_hierarchy | `Topic[]` `{id,label,parentId,keywords[],docIds[]}` | model_2 output (2 levels), validated | `server/model/topicModel.ts` |
| concept_view | SVG canvas | words at positions, colour = concept, hulls | `web/src/components/ConceptView.tsx` |
| topic_view | tree + doc list + doc detail | topic hierarchy and documents | `web/src/components/TopicView.tsx` |
| selected_topic / topic_documents / selected_document / document_keywords | client state | process 2 | `web/src/App.tsx`, `TopicView.tsx` |
| selected_words | `string[]` client state | lasso/click selection on canvas | `ConceptView.tsx` |
| edit_action | `'promote'|'demote'|'reassign'|'split'|'merge'|'remove'` | context menu | `web/src/components/ContextMenu.tsx`, `server/tools/concepts.ts` |
| quality_scores | `QualityScore[]` | concept cohesion/separation/size, word fit, topic coherence | `server/tools/recommender.ts` |
| recommendations / recommendation | `Recommendation[]` `{id,action,words,target,reason,severity}` | ranked rule output / the top one | `server/tools/recommender.ts` |
| target_region | `{x0,y0,x1,y1}` | canvas bbox of affected words | `server/tools/recommender.ts` |
| accepted_action | `'accept'|'skip'` | tour buttons | `web/src/components/GuidedTour.tsx` |
| projection_update / topic_update | button clicks | toolbar | `web/src/components/Toolbar.tsx` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | tool_1 extract | `extractKeywords()` tokenise, stop words, TF-IDF | `server/tools/text.ts` |
| 1 | model_1 extract | `extractSeedConcepts()` → `callModel` | `server/model/seedConcepts.ts` |
| 1 | tool_2 expand | `expandConcepts()` nearest neighbours in embedding space | `server/tools/expand.ts` |
| 1 | human modify | Seed-concept review editor (rename, add/remove words, add/delete concept) | `web/src/components/InitWizard.tsx` |
| 1 | tool_1 evaluate | `descriptorScores()` | `server/tools/text.ts` |
| 1 | tool_3 translate | `projectWords()` | `server/tools/projection.ts` |
| 1 | tool_4 assign | `buildHierarchy()` (concepts + 2-means sub-concepts) | `server/tools/concepts.ts` |
| 1 | tool_4 modify | `weightKeywords()` | `server/tools/weights.ts` |
| 1 | model_2 train | `trainTopicModel()` → `callModel` | `server/model/topicModel.ts` |
| 1 | tool_4 translate | render ConceptView + TopicView | `web/src/components/*` |
| 2 | human select (topic) | click in topic tree | `TopicView.tsx` |
| 2 | tool_4 select | `topicDocuments()` | `server/tools/topics.ts` |
| 2 | human select (doc) | click document row | `TopicView.tsx` |
| 2 | tool_4 extract | `documentKeywords()` | `server/tools/text.ts` |
| 3 | human select | click / shift-click / lasso on canvas, or click node in outline | `ConceptView.tsx` |
| 3 | human specify | right-click context menu | `ContextMenu.tsx` |
| 3 | tool_4 modify | `applyEdit()` | `server/tools/concepts.ts` |
| 4 | tool_5 evaluate | `evaluateQuality()` | `server/tools/recommender.ts` |
| 4 | tool_5 assign | `recommend()` rules + ranking | `server/tools/recommender.ts` |
| 4 | tool_5 select | `nextRecommendation()` + `targetRegion()` | `server/tools/recommender.ts` |
| 4 | human select | Accept / Skip / Stop in tour card | `GuidedTour.tsx` |
| 4 | tool_4 modify | `applyEdit()` (same as process 3) | `server/tools/concepts.ts` |
| 5 | human specify | "Update projection" button | `Toolbar.tsx` |
| 5 | tool_3 translate | `projectWords()` | `server/tools/projection.ts` |
| 5 | tool_4 translate | animated redraw of ConceptView | `ConceptView.tsx` |
| 6 | human specify | "Update TM" button | `Toolbar.tsx` |
| 6 | tool_4 modify | `weightKeywords()` | `server/tools/weights.ts` |
| 6 | model_2 train | `trainTopicModel()` | `server/model/topicModel.ts` |
| 6 | tool_4 translate | TopicView redraw | `TopicView.tsx` |

## Images
The design lists none; layout is my own (see NOTES.md).

## Open choices and defaults taken

- **Model provider**: Claude Code CLI behind `callModel()`; JSON-schema structured output; responses cached by prompt hash so the "deterministic" topic model returns the same hierarchy for the same input. If the CLI fails, a clearly flagged deterministic fallback (k-means seeds / keyword-overlap topics) keeps the app usable.
- **model_2 (topic model)**: the design calls it a deterministic hierarchical topic model; the experiment requires every model step to use the CLI, so it is an LLM prompted to act as a keyword-weighted hierarchical topic model, with validation + deterministic repair of document assignments.
- **Embeddings**: no internet/API → corpus-trained PPMI-SVD vectors by default; optional GloVe file.
- **Corpus**: bundled original 120-document sample; upload of .txt/.json/.csv also supported.
- **Layout**: toolbar on top; concept canvas (left, ~60%) with hierarchy outline; topic view (right); guided-tour card floating over the canvas.
- **Persistence**: in-memory + `data/workspace.json`.
- No steps beyond the design are added.
