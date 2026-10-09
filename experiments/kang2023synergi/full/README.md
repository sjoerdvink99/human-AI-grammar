# System X — research threads from citation clips

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from `design.json` (Human-AI grammar design). A scholar reads papers, clips
citation-bearing passages, generates hierarchical **research threads** from them (citation graph → ranking →
full-text retrieval → citing sentences → clustering → LLM labels), inspects the evidence, curates an outline,
and opens references to keep exploring.

## Run

```bash
npm install
npm run build        # builds the client into client/dist
npm start            # http://localhost:3001  (serves API + built client)
# or, for development with hot reload:
npm run dev          # API on :3001, Vite client on http://localhost:5173
```

Requirements: Node 20+, network access (OpenAlex, Crossref, arXiv, Hugging Face for the embedding model on first
use), and the `claude` CLI logged in. Optional environment variables:

| variable | effect |
|---|---|
| `OPENALEX_API_KEY` | own OpenAlex budget (anonymous use shares a small daily budget per IP) |
| `CLAUDE_MODEL` | passed as `--model` to the Claude CLI |
| `CLAUDE_BIN` | path to the Claude CLI |
| `EMBED_MODEL_1`, `EMBED_MODEL_2` | Hugging Face model ids for model_1 / model_2 |
| `EMBED_FALLBACK=1` | use the hashed TF-IDF embedding instead of a neural model |
| `PORT`, `DATA_DIR` | server port, persistence directory (default `./data`) |

Checks: `npm run typecheck`, `npm test` (unit tests), `node scripts/walkthrough.mjs` (Playwright walkthrough of
all six processes against a running server; screenshots in `walkthrough/`).

## Design → code

| process | transformation | code |
|---|---|---|
| 1 Collect citation clips | `paper_1 → [human select] → saved_clips_1*` | `client/src/components/PdfReader.tsx` (selection → *Save clip*), `POST /api/clips` in `server/src/index.ts` (rejects passages without citation markers) |
| 2 Generate research threads | `[human select] → selected_clips_1*` | `client/src/components/ClipsPanel.tsx` (checkboxes + *Generate threads*) |
| | `[tool_6 extract] → seed_references_1*` | `server/src/pipeline/seedReferences.ts` `extractSeedReferences()` |
| | `[tool_1 execute] → citation_graph_1` | `server/src/pipeline/citationGraph.ts` `buildCitationGraph()` via `server/src/scholar.ts` (OpenAlex) |
| | `[model_1 translate] → context_embeddings_1*` | `server/src/pipeline/rank.ts` `embedContext()` → `embed('model_1', …)` |
| | `[tool_2 execute] → ranked_papers_1*` | `server/src/pipeline/rank.ts` `beliefPropagation()` |
| | `[tool_3 match] → source_documents_1*` | `server/src/pipeline/retrieve.ts` `retrieveDocuments()` |
| | `[tool_4 extract] → citation_contexts_1*` | `server/src/pipeline/parsePdf.ts` `parsePdf()` + `extractCitationContexts()` |
| | `[model_2 translate] → citation_embeddings_1*` | `embed('model_2', …)` in `server/src/pipeline/generateThreads.ts` |
| | `[tool_5 select] → relevant_contexts_1* + relevant_embeddings_1*` | `server/src/pipeline/filterCluster.ts` `filterContexts()` |
| | `[tool_5 compose] → thread_hierarchy_1` | `server/src/pipeline/filterCluster.ts` `clusterHierarchy()` (Ward agglomerative, 3 cuts) |
| | `[model_3 generate]~ → thread_labels_1*` | `server/src/pipeline/label.ts` `labelThreads()` → `callModel()` in `server/src/model/provider.ts` |
| | `[tool_5 compose] → thread_hierarchy_2` | `server/src/pipeline/assemble.ts` `assembleThreads()` |
| 3 Inspect recommended threads | `[human select] → selected_thread_1`, `[tool_6 select] → supporting_contexts_1*` | `client/src/components/ThreadsPanel.tsx` (`ThreadRow` expand, `supportingContexts()`) |
| 4 Import threads into an outline | `[human select] → selected_nodes_1*`, `[human compose] → outline_2` | drag/+ in `ThreadsPanel.tsx`, drop in `client/src/components/OutlineEditor.tsx`, `threadToOutline()` in `client/src/lib/outline.ts` |
| | `[tool_6 extract] → references_1*` | `deriveReferences()` in `client/src/lib/outline.ts`, shown by `ReferencesPanel.tsx` |
| 5 Refine the research outline | `[human modify] → outline_3`, `[tool_6 extract]` (loop) | `OutlineEditor.tsx` (rename, nest, drag-rearrange, merge, remove); references recomputed on every change in `App.tsx` |
| 6 Explore additional source papers | `[human select] → selected_reference_1`, `[tool_6 execute] → paper_2`, `[human select] → saved_clips_2*` | `ReferencesPanel.tsx` → `POST /api/papers/open-reference` → `PdfReader.tsx` |

The swappable model entry points are `callModel()` (`server/src/model/provider.ts`, Claude Code CLI) and
`embed()` (`server/src/model/embeddings.ts`, local sentence embeddings).
