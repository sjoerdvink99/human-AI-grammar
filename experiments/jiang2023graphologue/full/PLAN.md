# PLAN — System X (LLM responses as interactive node-link diagrams)

Design: `design.json` (19 processes, no representation descriptions, no references, no images).
Per the experiment instructions, every open choice below takes the recommended default without waiting for confirmation.

## Stack (empty repository → minimal stack)

- **Backend:** Node 20, zero-dependency `node:http` server (`server.js`). It serves static files and exposes one JSON endpoint per model operation.
- **Model provider:** one function, `callModel(prompt, {system})` in `server/llm.js`. It spawns `claude -p --output-format json --tools "" --no-session-persistence` with `CLAUDECODE` removed from the environment and returns `.result`. Swap the provider by replacing this one function.
- **Frontend:** a single page, vanilla ES modules, hand-written SVG diagrams (no build step).
- **Shared tool code:** `public/lib/*.js` (pure ESM). Both the browser and the Node tests import it.
- **Tests:** `node --test` (parser, validation, trim, merge, layout, prompt composition). Type checking uses `tsc --checkJs` through `npx` when it is available, and JSDoc types throughout.

## Inferred representation descriptions (the design gives none)

| identifier | type | contents | file |
|---|---|---|---|
| question | `string` | the user's question | `public/app.js` state.question |
| annotation_rules | `string` constant | the inline annotation grammar the model must follow | `public/lib/prompts.js` ANNOTATION_RULES |
| initial_prompt | `{system,user}` | rules + question | `prompts.js` composeInitialPrompt |
| annotated_paragraphs | `string[]` | paragraphs with inline tags: entity `[text ($N1)]`, relationship `[text ($R, $N1, $N2, $H)]` where `$H`/`$L` is saliency | state.annotated (versioned through `state.version`) |
| paragraphs | `string[]` | the same paragraphs with tags stripped | `annotation.js` parseParagraph().text |
| entities | `{id,text,start,end,para}[]` | one per entity mention; the same id across mentions = co-reference | parseParagraph().entities |
| relationships | `{id,text,source,target,saliency,start,end,para}[]` | one per relationship mention | parseParagraph().relationships |
| diagrams | `{nodes,edges}[]` | one graph per paragraph | `graph.js` buildDiagram |
| annotation_errors | `{type,sentenceIndex,detail}[]` | orphan entity / dangling relationship | `annotation.js` findAnnotationErrors |
| correction_prompts / corrected_sentences | prompt / `{index,sentence}[]` (validated JSON) | | `prompts.js`, `/api/correct` |
| summary_prompts / annotated_summaries | prompt / one annotated sentence per paragraph | validated: unknown ids and `$L` relations are stripped | `/api/summary`, `annotation.js` sanitizeSummary |
| summaries / summary_entities / summary_relationships / summary_diagrams | the same structures, built from the summary | | `app.js` state.summaries |
| outline_prompts / markdown_outlines / outlines | prompt / Markdown / rendered HTML | | `/api/outline`, `markdown.js` |
| selected_node, node_request | `{para,id}` / `'explain' \| 'examples'` | | node toolbar |
| node_prompt / node_expansion | prompt / annotated sentences | | `/api/node` |
| selected_paragraph, paragraph_expansion_prompt, additional_sentences | | “Tell me more” | `/api/expand` |
| add_paragraph_request, additional_paragraph_prompt, additional_paragraph | | “Add paragraph” | `/api/add-paragraph` |
| graph_element_selection, text_span_selection, matching_* | `{kind:'node'\|'edge', id}` | hover/click highlight | state.hover / state.pinned |
| saliency_filter | `'all' \| 'high'` | | toolbar toggle |
| detail_view | `'original' \| 'summary' \| 'outline'` per paragraph | | paragraph tabs |
| annotation_visibility | `boolean` | | toolbar toggle |
| collapse_node / collapsed_leaf_nodes / collapsed_text_spans | | | state.collapsed |
| trim_node | `{para,id}` | | node toolbar “Trim” |
| merge_source_node / merge_target_node | | drag one node onto another | `diagramView.js` drag |
| merge_view_request / split_view_request | `'split' \| 'merged'` | | toolbar toggle |
| merged_diagram | `{nodes,edges}` | union by shared entity id | `graph.js` mergeDiagrams |
| hidden_paragraphs | `Set<number>` | | checkbox per paragraph (merged view) |
| highlighted_paragraph / paragraph_nodes | | hover a paragraph in merged view | |

## Transformations (process order)

| # | step | implementation |
|---|---|---|
| 1 | tool compose | `prompts.js` composeInitialPrompt (server `/api/generate`) |
| 1 | model generate~ | `llm.js` callModel |
| 1 | tool extract | `annotation.js` parseParagraph, splitParagraphs |
| 1 | tool translate | `graph.js` buildDiagram + layout, `diagramView.js` render |
| 2 | tool evaluate | `annotation.js` findAnnotationErrors (runs when a paragraph completes) |
| 2 | tool compose | `prompts.js` composeCorrectionPrompt |
| 2 | model modify~ | `/api/correct` → callModel, JSON validated |
| 2 | tool modify | `annotation.js` replaceSentences |
| 3 | tool compose / model generate~ / tool extract / tool translate | `composeSummaryPrompt`, `/api/summary`, `sanitizeSummary` + parse, buildDiagram |
| 4 | tool compose / model translate~ / tool translate | `composeOutlinePrompt`, `/api/outline`, `markdown.js` renderMarkdown |
| 5 | human select / human specify | click node → toolbar “Explain” / “Examples” |
| 5 | tool compose / model generate~ / tool compose | `composeNodePrompt`, `/api/node`, `appendToParagraph` |
| 6 | human select / tool compose / model expand~ / tool compose | “Tell me more” button, `composeExpandPrompt`, `/api/expand` |
| 7 | human specify / tool compose / model generate~ / tool compose | “Add paragraph” button, `composeAddParagraphPrompt`, `/api/add-paragraph` |
| 8 | human select / tool match / tool modify | hover/click node or edge → `matchFromGraph` → CSS highlight |
| 9 | human select / tool match / tool modify | hover annotated span → `matchFromText` → highlight |
| 10 | human specify / tool select / tool translate | “High-saliency only” toggle → `filterBySaliency` |
| 11 | human select / tool select | Original / Summary / Outline tabs per paragraph |
| 12 | human specify / tool select | “Show annotations” toggle |
| 13 | human select / tool extract / tool modify | node toolbar “Collapse” → `collapseLeaves` → hide nodes + fade spans |
| 14 | human select / tool modify | node toolbar “Trim” → `trimEntity` |
| 15 | human select / tool modify | drag node onto node → `mergeEntities` |
| 16 | human specify / tool compose | “Merged diagram” toggle → `mergeDiagrams` |
| 17 | human specify / tool select | “Split diagrams” toggle |
| 18 | human select / tool select / tool compose | per-paragraph “include” checkbox in merged view |
| 19 | human select / tool match / tool modify | hover a paragraph in merged view → highlight its nodes |

After every change to a paragraph (processes 5, 6, 7, and 2's own output), process 2 runs once on that paragraph, and processes 3 and 4 regenerate its summary and outline. Correction runs at most once per change, so it cannot loop.

## Images

None in the design.

## Open choices → defaults taken

- Provider: Claude Code CLI behind `callModel`, with the model set by `CLAUDE_MODEL` (default: the CLI's default model).
- Persistence: none. State lives in memory in the browser.
- Real-time parsing: the CLI's json output is not streamed, so the response arrives whole. Paragraphs are then "completed" one by one, and each runs its own correction, summary and outline pipeline with visible loading states.
- Layout: two columns per paragraph (text on the left, diagram on the right). The merged view has all text on the left and a single sticky diagram on the right.
