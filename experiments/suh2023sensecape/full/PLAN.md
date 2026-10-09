# PLAN — System X (multi-level LLM exploration canvas)

Design: `design.json` (22 processes, no references, no images, no representation descriptions).
Per the experiment instructions this plan is not confirmed interactively; the recommended defaults below are taken.

## Stack (empty repo → minimal stack)

- **Frontend**: Vite + React 18 + TypeScript, `@xyflow/react` (node canvas with zoom, drag, edges, selection, sub-flows for groups), `zustand` (state, persisted to `localStorage`).
- **Backend**: Node + Express (TypeScript via `tsx`). One endpoint per model operation; every model call goes through `callModel()` in `server/model.ts`, which shells out to `claude -p --output-format json` with `CLAUDECODE` removed from the environment (provider swappable in that one function).
- `npm run dev` runs both (Vite proxies `/api` to Express on port 8787).

## Representations

| Identifier | Type (role medium) | Contents | File |
| --- | --- | --- | --- |
| canvas | artifact graph | `Canvas { id, topic, parentId, nodes, edges }` – the React Flow graph of one canvas | `src/types.ts`, `src/store.ts` |
| canvas_layout | artifact spatial | node `position`s (+ group sizes) inside `Canvas.nodes` | `src/store.ts` |
| node_text | artifact language | `TextNodeData.text` for user-created nodes | `src/types.ts` |
| selected_node / explain_node / question_node / subtopic_node / extracted_node / dive_node | selection categorical | the node id on which a toolbar action / double-click is invoked | `src/components/NodeToolbarActions.tsx`, `src/actions.ts` |
| prompt / explanation_prompt / question_prompt / subtopic_prompt / extracted_content_prompt / followup_prompt / abstraction_prompts / dive_subtopic_prompt / hierarchy_subtopic_prompt | instruction language | prompt strings composed by `compose*` functions | `server/prompts.ts` |
| response | artifact language | a turn in a `ResponseNode` conversation (`turns[i].response`) | `src/types.ts` |
| followup_response | artifact language | next turn appended to the same response node | `src/types.ts` |
| explanation, extracted_content_explanation | artifact language | `TextNodeData` with `origin: 'explanation'` | `src/types.ts` |
| questions | artifact language* | `QuestionsNodeData.questions` (exactly 25, validated) | `src/types.ts`, `server/index.ts` |
| subtopics, dive_subtopics | artifact language* | short terms (validated 1–6 words, 4–8 items), each becomes its own text node | `server/index.ts` |
| line_summaries | artifact language* | one summary per paragraph of the response (count validated) | `server/index.ts` |
| summary | artifact language | 1–2 sentence summary of the whole response | `server/index.ts` |
| keywords | artifact language* | 3–8 keywords | `server/index.ts` |
| zoom_level | instruction numeric | React Flow viewport zoom | `src/components/ResponseNode.tsx` |
| semantic_level / manual_semantic_level | selection categorical | `'full' | 'lines' | 'summary' | 'keywords'` (manual adds `'auto'`) | `src/semantic.ts` |
| displayed_text | artifact language | what the response node renders | `src/semantic.ts` |
| text_span | selection spatial | DOM text selection inside a response | `src/components/ResponseNode.tsx` |
| extracted_text | artifact language | new text node with `origin: 'extracted'` | `src/actions.ts` |
| canvas_texts | artifact language* | all node texts of a canvas | `src/actions.ts` |
| canvas_topic | label language | `Canvas.topic` | `src/store.ts` |
| hierarchy | artifact graph | parent links between canvases (`Canvas.parentId`) shown as tree | `src/store.ts`, `src/components/HierarchyPanel.tsx` |
| child_canvas / custom_child_canvas / generated_child_canvas / parent_canvas / independent_canvas / common_parent_canvas | artifact graph | new `Canvas` objects | `src/store.ts` |
| dive_topic, custom_topic, generated_topic, broad_topic, independent_topic, common_topic | language | topic strings for new canvases | `src/store.ts` |
| custom_parent, generated_parent, branch_selection | selection categorical | selected canvas id in hierarchy view | `src/components/HierarchyPanel.tsx` |
| transfer_selection | selection spatial | box/shift selection of nodes | React Flow selection |
| copied_subgraph | artifact graph | clipboard `{nodes, edges}` | `src/store.ts` |
| paste_location | instruction spatial | mouse position on target canvas | `src/components/CanvasView.tsx` |

## Transformations (process order)

| # | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | human specify | double-click empty canvas or "+ Node" → editable text node | `CanvasView.tsx`, `TextNode.tsx` |
| 1 | tool modify | `addTextNode` | `store.ts` |
| 2 | human select | node toolbar "Prompt" | `NodeToolbarActions.tsx` |
| 2 | tool extract | node text used verbatim as prompt | `server/prompts.ts composePrompt` |
| 2 | model_1 generate~ | `/api/prompt` | `server/index.ts` |
| 2 | tool modify | response node placed below, edge from source | `actions.ts runPrompt` |
| 3 | select / compose / model_1 / modify | "Explain" → `composeExplanationPrompt` → `/api/explain` → explanation node | same files |
| 4 | select / compose / model_2 / modify | "Questions" → `/api/questions` (25 validated) → questions node | same |
| 5 | select / compose / model_2 / modify | "Subtopics" → `/api/subtopics` → one text node per term | same |
| 6 | human specify / model_1 / tool modify (loop) | follow-up input under each response → `/api/followup` (conversation history) → new turn appended in same node | `ResponseNode.tsx`, `actions.ts runFollowup` |
| 7 | tool compose / model_2 generate~ | auto after each response turn: 3 prompts, 3 parallel model_2 calls via `/api/abstractions` | `server/index.ts` |
| 8 | human specify zoom / tool select / tool extract | zoom thresholds → level → displayed text | `semantic.ts`, `ResponseNode.tsx` |
| 9 | human select / tool extract | per-node level buttons (Auto/Full/Lines/Summary/Keywords) | `ResponseNode.tsx` |
| 10 | human select / tool extract / tool modify | highlight text → "Extract to node" button, or drag selection onto canvas | `ResponseNode.tsx`, `CanvasView.tsx` |
| 11 | select / compose / model_1 / modify | "Explain" on extracted node uses `composeExtractedContentPrompt` | `server/prompts.ts` |
| 12 | human modify | drag nodes | React Flow |
| 13 | human modify | connect handles (edges); "Group" selected nodes; "Ungroup" | `CanvasView.tsx`, `store.ts` |
| 14 | tool extract / model_2 generate~ / tool assign | debounced after content added → `/api/canvas-topic` → `Canvas.topic` | `actions.ts scheduleTopicUpdate` |
| 15 | select / extract / modify / compose / model_2 / modify | double-click node → portal + child canvas → `/api/subtopics` (dive prompt) → nodes on child | `actions.ts semanticDive` |
| 16 | select / specify / modify | hierarchy: select canvas → "Custom subtopic" form | `HierarchyPanel.tsx` |
| 17 | select / compose / model_2 / modify | hierarchy: "Generated subtopic" → `/api/hierarchy-subtopic` | `HierarchyPanel.tsx`, `actions.ts` |
| 18 | specify / modify | "Broad topic" form → new parent above selected canvas's root | `HierarchyPanel.tsx`, `store.ts` |
| 19 | specify / modify | "New hierarchy" form → new root canvas | same |
| 20 | specify / modify | "Connect hierarchies" form (checkbox roots + topic) | same |
| 21 | select / extract / specify / compose | box-select, Ctrl/⌘+C, switch canvas, Ctrl/⌘+V at cursor (edges preserved) | `CanvasView.tsx`, `store.ts` |
| 22 | select / modify | hierarchy: "Delete branch" (confirm) | `HierarchyPanel.tsx`, `store.ts` |

## Model roles

- **model_1** (`sonnet`): conversational generation (prompt, explain, follow-up, extracted explanation). Free text.
- **model_2** (`haiku`): structured auxiliary generation (questions, subtopics, abstractions, canvas topic, hierarchy subtopic). JSON-schema structured output + server-side validation.

## Images

None in the design.

## Open choices and defaults taken

- Provider: local Claude Code CLI; persistence: localStorage; layout: hierarchy outline on the left, canvas on the right; zoom thresholds full ≥ 0.9 > lines ≥ 0.65 > summary ≥ 0.4 > keywords.
- Generative handling: loading placeholder nodes, error state with Retry, Regenerate on generated nodes.
