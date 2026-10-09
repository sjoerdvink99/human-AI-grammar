# Concept–Topic Workspace

An interactive visual-analytics workspace in which a domain expert refines a hierarchy of semantic concepts on a
word canvas and uses those refinements to steer a hierarchical topic model. Built from the Human-AI grammar design in
[`design.json`](design.json) ("System X"); the plan is in [`PLAN.md`](PLAN.md) and every decision the design left open is
listed in [`NOTES.md`](NOTES.md).

![workspace](docs/screenshots/5-after-updates.png)

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. No API key is used.

```bash
npm install
npm run build        # type-check + build the client into dist/
npm start            # http://localhost:3001  (serves API + built client)
# or, for development with hot reload:
npm run dev          # client on http://localhost:5173, API on :3001
npm test             # unit tests for the deterministic tools and output validation
```

Environment variables (all optional):

| Variable | Effect |
| --- | --- |
| `CLAUDE_BIN` | path to the `claude` executable (default `claude`) |
| `CLAUDE_MODEL` | passed as `--model` to the CLI |
| `MODEL_CACHE=off` | disable the response cache in `data/model_cache/` |
| `EMBEDDINGS_PATH` | a GloVe/word2vec text file to use as pretrained word vectors; otherwise vectors are trained on the corpus |
| `PORT` | server port (default 3001) |

## Using it

1. **Choose a corpus** (bundled 120-document sample, or upload `.txt`/`.json`/`.csv`) and the number of concepts, then
   *Extract seed concepts*. Review the concepts: rename, remove or add words, add or delete concepts. *Build workspace*.
2. **Topic view** (right): click a topic to list its documents, click a document to read it with its keywords
   highlighted; those keywords are also ringed on the concept canvas. Topic keywords are coloured by the concept they belong to.
3. **Concept view** (left): click / shift-click words, shift-drag to lasso, or click a concept in the hierarchy outline.
   Right-click (or *Actions…*) to **reassign, split, merge, promote, demote** or **remove** words/concepts.
4. **Start guided tour**: the system ranks corrective edits from monitored concept and topic quality, zooms to the
   affected region, and you **Accept** or **Skip** each suggestion until you **Stop**.
5. **Update projection** recomputes the word positions from the refined concepts (words animate to their new places).
   **Update TM** re-weights keywords from the concepts and retrains the topic model. An orange dot marks either as stale.

## Design → code

The model provider is one function, `callModel()` in [`server/model/provider.ts`](server/model/provider.ts): it runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment, validates
the output, and caches validated responses by input hash.

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 Initialize | `[tool_1 extract]` corpus_keywords | `extractKeywords()` — [`server/tools/text.ts`](server/tools/text.ts) |
| 1 | `[model_1 extract]` seed_concepts | `extractSeedConcepts()` → `callModel` — [`server/model/seedConcepts.ts`](server/model/seedConcepts.ts) |
| 1 | `[tool_2 expand]` concept_vectors | `expandConcepts()` — [`server/tools/expand.ts`](server/tools/expand.ts) (vectors: [`embeddings.ts`](server/tools/embeddings.ts)) |
| 1 | `[human modify]` concept_vectors_2 | review step of [`web/src/components/InitWizard.tsx`](web/src/components/InitWizard.tsx) |
| 1 | `[tool_1 evaluate]` descriptor_scores | `descriptorScores()` — [`server/tools/text.ts`](server/tools/text.ts) |
| 1 | `[tool_3 translate]` word_positions | `projectWords()` — [`server/tools/projection.ts`](server/tools/projection.ts) |
| 1 | `[tool_4 assign]` concept_hierarchy | `buildHierarchy()` — [`server/tools/concepts.ts`](server/tools/concepts.ts) |
| 1 | `[tool_4 modify]` weighted_keywords | `weightKeywords()` — [`server/tools/weights.ts`](server/tools/weights.ts) |
| 1 | `[model_2 train]` topic_hierarchy | `trainTopicModel()` → `callModel` — [`server/model/topicModel.ts`](server/model/topicModel.ts) |
| 1 | `[tool_4 translate]` concept_view, topic_view | [`ConceptView.tsx`](web/src/components/ConceptView.tsx) (+ label layout [`layout.ts`](web/src/layout.ts)), [`TopicView.tsx`](web/src/components/TopicView.tsx) |
| 2 Inspect | `[human select]` selected_topic | topic row click — `TopicView.tsx` |
| 2 | `[tool_4 select]` topic_documents | `topicDocuments()` — [`server/tools/topics.ts`](server/tools/topics.ts), `GET /api/topics/:id/documents` |
| 2 | `[human select]` selected_document | document row click — `TopicView.tsx` |
| 2 | `[tool_4 extract]` document_keywords | `documentKeywords()` — `server/tools/text.ts`, `GET /api/documents/:id` |
| 3 Direct refinement | `[human select]` selected_words | click / shift-click / lasso / outline — `ConceptView.tsx` |
| 3 | `[human specify]` edit_action | [`ContextMenu.tsx`](web/src/components/ContextMenu.tsx) |
| 3 | `[tool_4 modify]` concept_hierarchy | `applyEdit()` — `server/tools/concepts.ts`, `POST /api/concepts/edit` |
| 4 Guided refinement | `[tool_5 evaluate]` quality_scores | `evaluateQuality()` — [`server/tools/recommender.ts`](server/tools/recommender.ts) |
| 4 | `[tool_5 assign]` recommendations | `recommend()` — `server/tools/recommender.ts` |
| 4 | `[tool_5 select]` recommendation + target_region | `nextRecommendation()`, `targetRegion()` — `server/tools/recommender.ts` |
| 4 | `[human select]` accepted_action | Accept / Skip in [`GuidedTour.tsx`](web/src/components/GuidedTour.tsx) |
| 4 | `[tool_4 modify]` concept_hierarchy | `applyEdit()` via `Workspace.guideRespond()` — [`server/workspace.ts`](server/workspace.ts) |
| 5 Update projection | `[human specify]` projection_update | *Update projection* — [`Toolbar.tsx`](web/src/components/Toolbar.tsx) |
| 5 | `[tool_3 translate]` word_positions_2 | `projectWords()` via `Workspace.updateProjection()` |
| 5 | `[tool_4 translate]` concept_view_2 | animated redraw in `ConceptView.tsx` |
| 6 Update TM | `[human specify]` topic_update | *Update TM* — `Toolbar.tsx` |
| 6 | `[tool_4 modify]` weighted_keywords_2 | `weightKeywords()` via `Workspace.updateTopics()` |
| 6 | `[model_2 train]` topic_hierarchy_2 | `trainTopicModel()` |
| 6 | `[tool_4 translate]` topic_view_2 | `TopicView.tsx` re-render (version shown in the header) |

Shared representation types are in [`shared/types.ts`](shared/types.ts); application state, named after the design's
identifiers, lives in the `Workspace` class in [`server/workspace.ts`](server/workspace.ts) and is saved to
`data/workspace.json`.
