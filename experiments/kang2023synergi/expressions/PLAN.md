# PLAN — System X

The design has six processes, no descriptions, no representation descriptions, no references and no images.
Reading of the design: a scholar reads a paper and saves **clips** (highlighted passages). From chosen clips the
system extracts the papers they cite, builds a citation graph, ranks related papers, pulls **citation contexts**
(sentences in those papers that cite other work), keeps the ones relevant to the clips, clusters them into a
hierarchy of **threads**, and has a model name each thread. The user browses threads, composes an **outline** from
them, edits it, and opens referenced papers to clip more. That closes the loop back to process 1/2.

Defaults taken without asking (per the experiment instructions):

| Open choice | Default |
| --- | --- |
| Stack | Vite + React + TypeScript frontend, Express + TypeScript backend (run with `tsx`), one `npm run dev` |
| Model provider | `claude -p --output-format json` subprocess with `CLAUDECODE` removed, behind `server/provider.ts` (`complete()` / `embed()`) |
| Scholarly data | OpenAlex API (works, references, citing works, abstracts). Semantic Scholar is rate-limited (429) from this machine |
| Full text | arXiv HTML (`arxiv.org/html/<id>`), falling back to ar5iv (`ar5iv.labs.arxiv.org/html/<id>`); both are LaTeXML with `<cite>` links into the bibliography |
| Embeddings (model_1, model_2 translate) | No embedding endpoint is available through the CLI, so the model translates each text into weighted concepts and code hashes them into a 512‑d unit vector. Swappable in `embed()` |
| Persistence | Client state in `localStorage`; server-side disk cache (`.cache/`) for HTTP fetches and embeddings |
| Layout | Three columns: Reader + clips (left), Threads (middle), Outline + references (right) |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| paper | `Paper` | arXiv id, title, sections → paragraphs → segments (text / cite marker), bibliography | `shared/types.ts`, `client/src/components/Reader.tsx` |
| saved_clips | `Clip[]` | text, source paper, bib keys of citations inside the selection | `client/src/state.ts`, `ClipsPanel.tsx` |
| selected_clips | `Clip[]` (checked subset) | | `ClipsPanel.tsx` |
| seed_references | `WorkRecord[]` | OpenAlex works cited by the selected clips (or the clip's paper when it cites nothing) | `server/tools/tool6_library.ts` |
| citation_graph | `CitationGraph` | nodes = works, edges = citing→cited | `server/tools/tool1_graph.ts` |
| context_embeddings | `number[][]` | vectors for clips and graph nodes | `server/pipeline.ts` via `provider.embed` |
| ranked_papers | `RankedPaper[]` | work + personalized PageRank score | `server/tools/tool2_rank.ts` |
| source_documents | `Paper[]` | full texts of top ranked papers that exist on arXiv | `server/tools/tool3_match.ts` |
| citation_contexts | `CitationContext[]` | sentence, citing paper, cited bib entries, section | `server/tools/tool4_contexts.ts` |
| citation_embeddings | `number[][]` | one per context | `server/pipeline.ts` |
| relevant_contexts / relevant_embeddings | subsets + relevance score | | `server/tools/tool5_threads.ts` |
| thread_hierarchy (v1 unlabeled, v2 labeled) | `ThreadNode` tree | id, label, summary, children, contextIds | `server/tools/tool5_threads.ts` |
| thread_labels | `{id,label,summary}[]` | | `server/models.ts` |
| selected_thread | thread id | | `ThreadsPanel.tsx` |
| supporting_contexts | `CitationContext[]` under the thread | | `client/src/tool6.ts` |
| outline (v1 empty, v2 composed, v3 edited) | `OutlineNode` tree | text, children, contextIds | `OutlinePanel.tsx`, `client/src/outline.ts` |
| selected_nodes | thread / context ids checked in the thread tree | | `ThreadsPanel.tsx` |
| references | `Reference[]` | numbered, unique cited works found in the outline | `client/src/tool6.ts` |
| selected_reference | `Reference` | | `OutlinePanel.tsx` |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | human select: highlight text → Save clip | `Reader.tsx` |
| 2 | human select: check clips | `ClipsPanel.tsx` |
| 2 | tool_6 extract seed references | `tool6_library.extractSeedReferences` |
| 2 | tool_1 execute citation graph | `tool1_graph.buildCitationGraph` |
| 2 | model_1 translate → context embeddings | `models.embedGraphContext` → `provider.embed` |
| 2 | tool_2 execute personalized PageRank | `tool2_rank.rankPapers` |
| 2 | tool_3 match ranked papers → full texts | `tool3_match.matchSourceDocuments` |
| 2 | tool_4 extract citation contexts | `tool4_contexts.extractCitationContexts` |
| 2 | model_2 translate → citation embeddings | `models.embedCitationContexts` → `provider.embed` |
| 2 | tool_5 select relevant | `tool5_threads.selectRelevant` |
| 2 | tool_5 compose hierarchy | `tool5_threads.composeHierarchy` |
| 2 | model_3 generate~ labels | `models.generateThreadLabels` (validated, retry, "Relabel" button) |
| 2 | tool_5 compose labels into hierarchy | `tool5_threads.applyLabels` |
| 3 | human select thread; tool_6 select supporting contexts | `ThreadsPanel.tsx`, `client/src/tool6.selectSupportingContexts` |
| 4 | human select nodes; human compose into outline; tool_6 extract references | `ThreadsPanel.tsx`, `OutlinePanel.tsx`, `tool6.extractReferences` |
| 5 | human modify outline (loop); tool_6 extract re-run | `OutlinePanel.tsx` |
| 6 | human select reference; tool_6 execute open paper; human select clips | `OutlinePanel.tsx`, `tool6_library.openReference`, `Reader.tsx` |

No steps are added beyond the design. Images: none in the design.
