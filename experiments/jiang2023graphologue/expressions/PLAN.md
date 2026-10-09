# PLAN — System X

The design has 19 processes, no descriptions, no representation descriptions, no references, and no images.
The plan below fills in what the design leaves open. Per the experiment instructions, the recommended
default is taken for every open choice without waiting for confirmation.

## What the application is (inferred)

A question-answering reader. The user asks a question. The model answers in paragraphs whose text carries
inline annotations for entities and relationships. Deterministic tools parse the annotations into
entity/relationship records and turn each paragraph into a node-link diagram shown beside it. The user
then reads, explores, and edits the answer through text and diagrams together: expanding nodes and
paragraphs, adding paragraphs, highlighting between text and graph, filtering by saliency, collapsing,
trimming, and merging nodes, merging all diagrams into one, and switching to summary or outline detail.

## Stack

| Concern | Choice |
| --- | --- |
| Backend | Node 20, built-in `http` module, no dependencies |
| Model | `claude -p --output-format json` started without `CLAUDECODE`, behind `callModel()` in `server/model.js` |
| Frontend | Vanilla ES modules + SVG, no build step |
| Shared tools | `shared/annotation.js` — pure functions used by browser and tests |
| Tests | `node --test` |
| Persistence | None (in-memory browser state); one answer session at a time |

## Annotation format (data format for `annotated_paragraphs`)

- Entity: `[[surface text|e1]]`
- Relationship: `[[relational phrase|e1->e2|high]]` or `...|low]]` (saliency)
- Paragraphs separated by a blank line. Entity ids are global across the whole answer.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| question | `string` | the user's question | public/app.js (`state.question`) |
| annotation_rules | `string` | editable annotation instructions, default in server | server/prompts.js `ANNOTATION_RULES`, public/app.js |
| initial_prompt | `string` | composed prompt | server/prompts.js `composeInitialPrompt` |
| annotated_paragraphs (v1–v6) | `string[]` | paragraphs with inline markup; version counter in `state.version` | public/app.js `state.annotatedParagraphs` |
| paragraphs | `string[]` | plain text per paragraph | shared/annotation.js `extract` |
| entities | `{id,text,p,start,end}[]` | one record per mention | shared/annotation.js `extract` |
| relationships | `{id,text,source,target,saliency,p,start,end}[]` | one record per relation mention | shared/annotation.js `extract` |
| diagrams | `{p,nodes[],edges[]}[]` | one node-link graph per paragraph | shared/annotation.js `translateDiagrams` |
| annotation_errors | `{p,sentence,problems[]}[]` | evaluation of markup per sentence | shared/annotation.js `evaluateAnnotations` |
| correction_prompts / corrected_sentences | `string[]` | one per erroneous sentence | server/prompts.js, server/server.js `/api/correct` |
| summary_prompts / annotated_summaries / summaries / summary_entities / summary_relationships / summary_diagrams | per paragraph | annotated summary per paragraph, parsed the same way | server/prompts.js, public/app.js `ensureSummaries` |
| outline_prompts / markdown_outlines / outlines | per paragraph | markdown bullet outline → indented plain outline | server/prompts.js, shared/annotation.js `translateOutline` |
| selected_node | `{p,id}` | node clicked in a diagram | public/app.js `state.selectedNode` |
| node_request | `'explain'|'examples'|'related'` | menu choice on selected node | public/app.js |
| node_prompt / node_expansion | `string` | prompt and annotated new paragraph | server/prompts.js, `/api/expand-node` |
| selected_paragraph / paragraph_expansion_prompt / additional_sentences | | paragraph index, prompt, annotated sentences | `/api/expand-paragraph` |
| add_paragraph_request / additional_paragraph_prompt / additional_paragraph | | button press, prompt, annotated paragraph | `/api/add-paragraph` |
| graph_element_selection, matching_text_spans, matching_graph_elements | | clicked node/edge → spans + elements | shared `matchGraphElement` |
| text_span_selection, text_matching_graph_elements, text_matching_spans | | selected text range → elements + spans | shared `matchTextSpan` |
| saliency_filter / filtered_relationships / saliency_filtered_diagrams | `'all'|'salient'` | | shared `filterBySaliency` |
| detail_view / displayed_text / displayed_diagram | `'full'|'summary'|'outline'` | | public/app.js `render` |
| annotation_visibility / annotation_display_paragraphs | `'highlighted'|'plain'|'raw'` | | public/app.js `renderParagraphText` |
| collapse_node / collapsed_leaf_nodes / collapsed_text_spans / collapsed_diagrams / deemphasized_paragraphs | | | shared `collapseLeaves` |
| trim_node | `{p,id}` | | shared `trimEntity` |
| merge_source_node / merge_target_node | `{p,id}` | | shared `mergeEntities` |
| merge_view_request / merged_diagram (v1,v2) / split_view_request / restored_diagrams | | | shared `composeMergedDiagram`, public/app.js |
| hidden_paragraphs | `Set<number>` | paragraphs excluded from merged diagram | public/app.js |
| highlighted_paragraph / paragraph_nodes / highlighted_merged_diagram | | hover a paragraph in merged view | shared `paragraphNodes` |

## Transformations in process order

| P | Step | Function / component | File |
| --- | --- | --- | --- |
| 1 | tool compose | `composeInitialPrompt` | server/prompts.js |
| 1 | model generate~ | `POST /api/generate` → `callModel` | server/server.js, server/model.js |
| 1 | tool extract | `extract` | shared/annotation.js |
| 1 | tool translate | `translateDiagrams` | shared/annotation.js |
| 2 | tool evaluate | `evaluateAnnotations` (auto after every new annotated text) | shared/annotation.js, public/app.js `commitAnnotated` |
| 2 | tool compose | `composeCorrectionPrompt` | server/prompts.js |
| 2 | model modify~ | `POST /api/correct` | server/server.js |
| 2 | tool modify | `applyCorrections` | shared/annotation.js |
| 2 | extract/translate | as P1 | |
| 3 | tool compose / model generate~ | `composeSummaryPrompt`, `POST /api/summarize` (one call per paragraph) | server |
| 3 | extract / translate | `extract`, `translateDiagrams` | shared |
| 4 | tool compose / model translate~ | `composeOutlinePrompt`, `POST /api/outline` | server |
| 4 | tool translate | `translateOutline` (markdown → indented text) | shared |
| 5 | human select / human specify | click node → node action bar, request menu | public/app.js |
| 5 | tool compose / model generate~ | `composeNodePrompt`, `POST /api/expand-node` | server |
| 5 | tool compose | `insertParagraphAfter` | shared |
| 5 | extract / translate (loop) | `commitAnnotated` | public/app.js |
| 6 | human select | "Expand paragraph" button on a paragraph | public/app.js |
| 6 | tool compose / model expand~ | `composeParagraphExpansionPrompt`, `POST /api/expand-paragraph` | server |
| 6 | tool compose | `appendToParagraph` | shared |
| 7 | human specify | "Add a paragraph" button | public/app.js |
| 7 | tool compose / model generate~ | `composeAdditionalParagraphPrompt`, `POST /api/add-paragraph` | server |
| 7 | tool compose | append | public/app.js |
| 8 | human select / tool match / tool modify | click node or edge → `matchGraphElement` → highlight classes | shared, public |
| 9 | human select / tool match / tool modify | select text or click span → `matchTextSpan` → highlight | shared, public |
| 10 | human specify / tool select / tool translate | saliency toggle → `filterBySaliency` → `translateDiagrams` | shared, public |
| 11 | human select / tool select | detail toggle (Full / Summary / Outline) | public/app.js |
| 12 | human specify / tool select | annotation toggle (Highlighted / Plain / Raw) | public/app.js |
| 13 | human select / tool extract / tool modify | node "Collapse" → `collapseLeaves` → hidden leaves + greyed spans | shared, public |
| 14 | human select / tool modify | node "Trim" → `trimEntity` | shared |
| 15 | human select ×2 / tool modify | node "Merge into…" then click target → `mergeEntities` | shared |
| 16 | human specify / tool compose | "Merge diagrams" → `composeMergedDiagram` | shared |
| 17 | human specify / tool select | "Split diagrams" → per-paragraph diagrams | public |
| 18 | human select / tool select / tool compose | paragraph checkboxes in merged view → recompose | public, shared |
| 19 | human select / tool match / tool modify | hover paragraph in merged view → `paragraphNodes` → highlight | shared, public |

## Images

None in the design.

## Open choices and defaults taken

| Choice | Default |
| --- | --- |
| Model provider | Claude Code CLI, swappable `callModel` |
| Persistence | none |
| Layout | question bar on top, toolbar, then rows: paragraph text left, its diagram right; merged view = text column + one large diagram |
| Diagram layout | own layered left-to-right layout in SVG |
| When P2 runs | automatically after any step that produces new annotated text (P1, P5, P6, P7) |
| When P3/P4 run | lazily, when the user switches detail view to Summary/Outline; cached per paragraph text |
| P5 request options | Explain more / Give examples / Related concepts |
| No steps added beyond the design. |
