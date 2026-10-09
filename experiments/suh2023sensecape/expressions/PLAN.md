# PLAN — System X

The design (`design.json`) has 22 processes and no goal, description, representation
descriptions, references, or images. Everything below that is not a grammar
expression is inferred and recorded here (and in NOTES.md). Per the experiment
instructions I take my recommended default for every open choice and proceed.

**Inferred goal:** an infinite canvas for exploring a topic with an LLM. Nodes hold
text; the user asks the model about a node, gets explanations, follow-up questions and
subtopics as new nodes, reads long answers at different levels of abstraction depending
on zoom, extracts spans into new nodes, and organises canvases into a hierarchy
(dive into a node → child canvas; add parent/sibling/independent canvases).

## Stack (empty repo → minimal stack)

| Layer | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript |
| Canvas | `@xyflow/react` (pan/zoom, drag, box-select, edges) |
| State | `zustand` store, persisted to `localStorage` |
| Backend | Node `http` server (`server/index.mjs`), no framework |
| Model provider | `server/llm.mjs` → `callModel()` spawns `claude -p --output-format json` with `CLAUDECODE` removed; single swap point |
| Tests | `vitest` for the deterministic tool steps |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| canvas | `Canvas` (graph) | id, topic, topicSource, parentId, nodes, edges | `src/types.ts`, `src/store.ts` |
| node_text | `string` on `NodeData.text` | user-written node text | `src/components/TextNode.tsx` |
| selected_node / explain_node / question_node / subtopic_node / extracted_node / dive_node | node id (React Flow selection) | the node an action is applied to | `src/components/NodeActions.tsx` |
| prompt, explanation_prompt, question_prompt, subtopic_prompt, extracted_content_prompt, dive_subtopic_prompt, hierarchy_subtopic_prompt, abstraction_prompts, followup_prompt | `{system, prompt, schema}` | composed prompts, one per operation | `server/operations.mjs` |
| response | `Exchange.answer` | model_1 answer to the node text | `src/types.ts` |
| followup_prompt / followup_response | `Exchange` appended to `thread` | follow-up Q/A rounds inside the same node; earlier rounds kept | `TextNode.tsx` |
| explanation, extracted_content_explanation | node with `origin: 'explanation'` | | |
| questions* | nodes with `origin: 'question'` (3–5) | | |
| subtopics*, dive_subtopics* | nodes with `origin: 'subtopic'` (3–6) | | |
| line_summaries*, summary, keywords* | `Abstractions` on each `Exchange` | one line per paragraph; 1–2 sentence summary; 3–6 keywords | `src/types.ts` |
| zoom_level | viewport zoom (number) | | `src/tools.ts` (`levelForZoom`) |
| semantic_level / manual_semantic_level | `'full' \| 'lines' \| 'summary' \| 'keywords'` | auto from zoom or chosen in toolbar | `src/tools.ts`, `Toolbar.tsx` |
| displayed_text | rendered text of an answer | | `TextNode.tsx` |
| text_span | DOM text selection inside an answer | | `TextNode.tsx` |
| extracted_text | node with `origin: 'extracted'`, edge to source | | `store.ts` |
| canvas_layout | node positions | | React Flow / store |
| canvas_texts* | texts of all nodes of a canvas | | `src/tools.ts` |
| canvas_topic | `Canvas.topic` (label) | | `store.ts` |
| hierarchy | derived from `Canvas.parentId` links | tree of canvases | `src/components/HierarchyPanel.tsx` |
| dive_topic, custom_topic, generated_topic, broad_topic, independent_topic, common_topic | topic strings for new canvases | | `HierarchyPanel.tsx` |
| child_canvas, custom_child_canvas, generated_child_canvas, parent_canvas, independent_canvas, common_parent_canvas | `Canvas` | | `store.ts` |
| transfer_selection / copied_subgraph / paste_location | selected nodes, clipboard subgraph, flow position | | `src/tools.ts`, `CanvasView.tsx` |
| branch_selection | canvas id in the hierarchy | | `HierarchyPanel.tsx` |

## Transformations

| # | Step | Code |
| --- | --- | --- |
| 1 | human specify node text → tool modify canvas | double-click pane / "+ Node" → `addNode`, editable textarea → `updateNodeText` |
| 2 | human select node → tool extract prompt → model_1 generate response → tool modify canvas | node toolbar "Ask" → `ask()` → op `answer` |
| 3 | select → compose → model_1 explanation → add node | "Explain" → op `explain` |
| 4 | select → compose → model_2 questions* → add nodes | "Questions" → op `questions` |
| 5 | select → compose → model_2 subtopics* → add nodes | "Subtopics" → op `subtopics` |
| 6 | human specify follow-up → model_1 → append to thread (loop) | follow-up field in chat node → op `followup` |
| 7 | tool compose abstraction prompts* → model_2 line summaries*, summary, keywords* | automatic after each answer → ops `lineSummaries`, `summary`, `keywords` |
| 8 | human zoom → tool select level → tool extract displayed text | `levelForZoom()` + `displayedText()` |
| 9 | human select level → displayed text | toolbar level buttons |
| 10 | human select text span → extract → new node | selection popup "Extract to node" |
| 11 | select extracted node → compose → model_1 explanation → add node | "Explain" on extracted node → op `explainExtracted` |
| 12 | human drag nodes (layout) | React Flow drag |
| 13 | human modify canvas | edit text, delete nodes/edges, connect nodes |
| 14 | tool extract canvas texts → model_2 topic → tool assign label | automatic after answers (unless user-named) + "↻" button → op `canvasTopic` |
| 15 | select node → dive in: child canvas → model_2 subtopics → fill child canvas | "Dive in" → `diveIn()` → op `subtopics` |
| 16 | select parent in hierarchy + type topic → child canvas | hierarchy "+" |
| 17 | select parent → model_2 generates subtopic → child canvas | hierarchy "✨" → op `hierarchySubtopic` |
| 18 | type broad topic → new parent canvas above current root | hierarchy "Add parent topic" |
| 19 | type topic → independent root canvas | hierarchy "New independent canvas" |
| 20 | type common topic → parent of all root canvases | hierarchy "Group top-level canvases" |
| 21 | select nodes → copy → choose paste location → paste into other canvas | Cmd/Ctrl+C, Cmd/Ctrl+V at mouse / pane context menu |
| 22 | select branch → modify hierarchy | hierarchy "🗑" deletes canvas and descendants |

## Open choices and defaults taken

- Provider: Claude Code CLI; model_1 = `sonnet` (answers/explanations), model_2 = `haiku` (abstractions/brainstorming); env `MODEL_1`, `MODEL_2`.
- Persistence: browser `localStorage`.
- Layout: left sidebar hierarchy tree, top toolbar, canvas fills the rest.
- No images in design → no mock-ups to follow.
