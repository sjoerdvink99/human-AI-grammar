# PLAN — System X (scholarly synthesis with research threads)

Repository was empty. Chosen stack (default taken, not confirmed interactively per experiment instructions):

- **Frontend**: Vite + React + TypeScript, `react-pdf` (pdf.js) for the PDF reader with a selectable text layer, native HTML5 drag-and-drop for the outline.
- **Backend**: Node + Express + TypeScript (run with `tsx`), JSON-file persistence in `data/`.
- **Model provider**: one function `callModel()` in `server/src/model/provider.ts` that runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- **Embeddings** (model_1, model_2): one function `embed(role, texts)` in `server/src/model/embeddings.ts`; local `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, falling back to a hashed TF-IDF vector if the model can't be loaded. The Claude CLI can't produce embeddings.
- **tool_1 scholarly metadata / citation graph API**: OpenAlex (free entity lookups, cheap filter queries, aggressively cached on disk), Crossref for resolving bibliography strings.
- **tool_3 document retrieval**: OpenAlex open-access locations → arXiv API title search (stands in for "web search").
- **tool_4 PDF parser**: `pdfjs-dist` in Node; sentence splitting + citation-marker detection + bibliography parsing.

## Representations

| id | type | contents | file |
|---|---|---|---|
| paper | `Paper {id, title, pdfUrl, openalexId?, bibliography: BibEntry[]}` | the paper being read | server/src/types.ts, client/src/components/PdfReader.tsx |
| saved_clips | `Clip[] {id, paperId, text, markers[], page}` | highlighted passages that **must contain a citation marker** (enforced on save) | server/src/routes, client ClipsPanel |
| selected_clips | `string[]` clip ids checked in the Outline Editor's clip list | | client ClipsPanel |
| seed_references | `Work[]` (OpenAlex works) | papers cited in the chosen clips | server/src/pipeline/seedReferences.ts |
| citation_graph | `{nodes: Work[], edges: [from,to][]}` | two-hop citation graph | server/src/pipeline/citationGraph.ts |
| context_embeddings | `number[][]` | embeddings of clips + node texts used to score nodes | server/src/pipeline/rank.ts |
| ranked_papers | `RankedWork[] {work, score}` | graph papers ranked by belief | server/src/pipeline/rank.ts |
| source_documents | `SourceDoc[] {work, text, bibliography}` | full texts of top-ranked papers | server/src/pipeline/retrieve.ts |
| citation_contexts | `CitationContext[] {id, text, sourceWork, cited: BibEntry[]}` | citing sentences | server/src/pipeline/parsePdf.ts |
| citation_embeddings / relevant_embeddings | `number[][]` | | server/src/pipeline/filterCluster.ts |
| relevant_contexts | `CitationContext[]` kept after relevance filtering | | server/src/pipeline/filterCluster.ts |
| thread_hierarchy | `ThreadNode` tree, 3 levels, leaves hold context ids | | server/src/pipeline/filterCluster.ts |
| thread_labels | `string` per thread node | | server/src/pipeline/label.ts |
| selected_thread | expanded thread id | | client ThreadsPanel |
| supporting_contexts | contexts under a thread grouped by source paper | | client ThreadsPanel |
| outline | `OutlineNode` tree (thread nodes with label, context cards) | | client OutlineEditor, server store |
| selected_nodes | dragged thread/context ids | | client DnD |
| references | `Reference[]` derived from outline contexts (source papers + cited entries) | | client/src/lib/references.ts |
| selected_reference | the reference clicked | | client ReferencesPanel |

## Transformations (process order)

| process | step | implementation |
|---|---|---|
| 1 | human select paper_1 → saved_clips | PdfReader text selection → "Save clip" (`POST /api/clips`) |
| 2 | human select clips | checkboxes in ClipsPanel + "Generate threads" |
| 2 | tool_6 extract → seed_references | `extractSeedReferences()` |
| 2 | tool_1 execute → citation_graph | `buildCitationGraph()` |
| 2 | model_1 translate → context_embeddings | `embed('model_1', …)` in `rankPapers()` |
| 2 | tool_2 execute → ranked_papers | `beliefPropagation()` |
| 2 | tool_3 match → source_documents | `retrieveDocuments()` |
| 2 | tool_4 extract → citation_contexts | `extractCitationContexts()` |
| 2 | model_2 translate → citation_embeddings | `embed('model_2', …)` |
| 2 | tool_5 select → relevant_contexts | `filterContexts()` |
| 2 | tool_5 compose → thread_hierarchy_1 | `clusterHierarchy()` (average-linkage agglomerative, 3 cuts) |
| 2 | model_3 generate~ → thread_labels | `labelThreads()` – recursive bottom-up, one prompt type, one call per level |
| 2 | tool_5 compose → thread_hierarchy_2 | `assembleThreads()` (attach labels, merge near-duplicate siblings) |
| 3 | human select thread / tool_6 select | ThreadsPanel expand → `supportingContexts()` grouped by paper |
| 4 | human select + compose | drag threads / context cards into OutlineEditor |
| 4 | tool_6 extract → references | `deriveReferences(outline)` |
| 5 | human modify → loop | edit label, add child, drag to rearrange, merge, delete; references recomputed on every change |
| 6 | human select reference → tool_6 execute → paper_2 | ReferencesPanel click → `POST /api/papers/open-reference` → PdfReader |
| 6 | human select → saved_clips_2 | same clip flow as process 1 |

No images in design. Generation runs stream progress over SSE; earlier runs are kept in a run list so the scholar can re-run with different clips.
