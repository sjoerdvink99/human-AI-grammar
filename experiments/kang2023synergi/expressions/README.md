# System X

![Screenshot of the rebuilt app](screenshot.webp)

You read a paper and save **clips** (highlighted passages). From the clips you pick, the app:

1. resolves the references the clips cite,
2. builds a citation graph around them,
3. ranks related papers,
4. pulls **citation sentences** from their full texts,
5. keeps the sentences relevant to your clips,
6. clusters them into a hierarchy of **threads**, which a model names.

You then browse the threads, compose an **outline** from them, edit it, and open any reference in the outline to read and clip it.

Built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and `NOTES.md` for the decisions the design left open.

## Run

Requirements: Node 20+, network access (OpenAlex, arXiv), and the `claude` CLI logged in.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm start          # build, then serve UI + API on http://localhost:3001
npm test           # unit tests for the deterministic tools
npm run typecheck
```

Environment variables you can set:

- `EMBED_MODEL`: model for the concept embeddings (default `haiku`).
- `LABEL_MODEL`: model for thread labels (default `sonnet`).
- `PORT`: server port (default 3001).

One "Find threads" run takes about 1–3 minutes. Most of that time is spent in the embedding calls. HTTP responses and embeddings are cached in `.cache/`, so repeated runs are faster.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `(paper_1)` loaded from arXiv | `server/tools/tool6_library.ts` `loadArxivPaper`, `server/arxiv.ts` |
| 1 | `[human select]` → `saved_clips_1*` | `client/src/components/Reader.tsx` (highlight → "Save clip") |
| 2 | `[human select]` → `selected_clips_1*` | `client/src/components/ClipsPanel.tsx` (checkboxes, "Find threads") |
| 2 | `[tool_6 extract]` → `seed_references_1*` | `server/tools/tool6_library.ts` `extractSeedReferences` |
| 2 | `[tool_1 execute]` → `citation_graph_1` | `server/tools/tool1_graph.ts` `buildCitationGraph` |
| 2 | `[model_1 translate]` → `context_embeddings_1*` | `server/models.ts` `embedGraphContext` → `server/provider.ts` `embed` |
| 2 | `[tool_2 execute]` → `ranked_papers_1*` | `server/tools/tool2_rank.ts` `rankPapers` (personalized PageRank) |
| 2 | `[tool_3 match]` → `source_documents_1*` | `server/tools/tool3_match.ts` `matchSourceDocuments` |
| 2 | `[tool_4 extract]` → `citation_contexts_1*` | `server/tools/tool4_contexts.ts` `extractCitationContexts` |
| 2 | `[model_2 translate]` → `citation_embeddings_1*` | `server/models.ts` `embedCitationContexts` |
| 2 | `[tool_5 select]` → `relevant_contexts_1*` + `relevant_embeddings_1*` | `server/tools/tool5_threads.ts` `selectRelevant` |
| 2 | `[tool_5 compose]` → `thread_hierarchy_1` | `server/tools/tool5_threads.ts` `composeHierarchy` |
| 2 | `[model_3 generate]~` → `thread_labels_1*` | `server/models.ts` `generateThreadLabels` (validated JSON with retry; the "↻ Relabel" button regenerates) |
| 2 | `[tool_5 compose]` → `thread_hierarchy_2` | `server/tools/tool5_threads.ts` `applyLabels` |
| 2 | orchestration and step log | `server/pipeline.ts` |
| 3 | `[human select]` → `selected_thread_1` | `client/src/components/ThreadsPanel.tsx` (click a thread label) |
| 3 | `[tool_6 select]` → `supporting_contexts_1*` | `client/src/tool6.ts` `selectSupportingContexts` |
| 4 | `[human select]` → `selected_nodes_1*` | `ThreadsPanel.tsx` (checkboxes on threads and sentences, or drag) |
| 4 | `[human compose]` → `outline_2` | `client/src/App.tsx` `addSelectedToOutline` / drop handlers, `client/src/outline.ts` |
| 4, 5 | `[tool_6 extract]` → `references_1*` | `client/src/tool6.ts` `extractReferences` (recomputed on every outline version) |
| 5 | `[human modify]` → `outline_3` (loop) | `client/src/components/OutlinePanel.tsx` (edit, reorder, indent, delete, drag, undo) |
| 6 | `[human select]` → `selected_reference_1` | `OutlinePanel.tsx` reference list |
| 6 | `[tool_6 execute]` → `paper_2` | `server/tools/tool6_library.ts` `openReference` |
| 6 | `[human select]` → `saved_clips_2*` | `Reader.tsx`: new clips are added to the same clip list, which feeds process 2 again |

All model calls go through `server/provider.ts`, which has two functions:

- `complete()` runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- `embed()` turns texts into vectors.

To switch providers, replace those two functions.
