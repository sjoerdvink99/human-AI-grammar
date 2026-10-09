# NOTES — decisions not determined by the design

The design gives 22 processes, a goal, and a description. It has no representation descriptions, no references, and no images. Everything below was my choice.

## Stack and libraries
- **Frontend**: Vite 6 + React 18 + TypeScript.
- **Canvas**: `@xyflow/react` **v12**. npm installed v13 first, but I pinned v12 because I know its API.
- **State**: `zustand` with the `persist` middleware.
- **Backend**: Express 5, run with `tsx`. `concurrently` runs the dev servers.
- **Tests**: `vitest` for unit tests. `playwright` (dev only) for the scripted walkthrough.
- **Persistence**: the whole workspace (canvases, hierarchy, clipboard) is saved to `localStorage` in the browser. There is no server database and no multi-user support. Model steps that were still running at reload time are marked as errors so they can be retried.
- **Model provider**: the local Claude Code CLI. It is called in `server/model.ts callModel()`, the one function to replace to swap providers. Each call runs `claude -p --output-format json --model <m> --system-prompt <s> --tools "" --no-session-persistence` with `CLAUDECODE` removed from the environment. The prompt is passed on stdin and the working directory is the OS temp dir, so no project CLAUDE.md is picked up. Structured outputs use `--json-schema` and read `structured_output`. If that field is missing, the JSON is parsed out of the text result.

## Model roles and prompts
- **model_1** (default `sonnet`) handles conversation: Prompt, Explain, Follow-up, and Explain on an extracted passage. Its system prompt asks for plain prose in short paragraphs with no Markdown. The server also strips leftover `**bold**` and `#` heading marks, because responses render as plain paragraphs, and paragraphs are the units for line summaries.
- **model_2** (default `haiku`) handles structured helper tasks: questions, subtopics, abstractions, canvas topic, dive subtopics, and hierarchy subtopic. Its system prompt asks for exactly the requested JSON.
- **Prompt (P2)**: the node text is sent verbatim, following "using the node text directly as its prompt".
- **Explain (P3)**: `"Explain the following:\n\n<text>"`.
- **Explain extracted (P11)**: a separate prompt. It says the passage was taken from a longer answer and asks for its meaning, definitions of its terms, and context. Only the extracted text is sent, not the source response, because the design's preceding state holds only `canvas_7 + extracted_text_1`.
- **Questions (P4)**: asks for exactly 25 questions covering a set of angles (definitions, causes, history, and so on). The server checks there are at least 25 unique questions, keeps 25, adds a missing "?", and retries the model once if validation fails.
- **Subtopics (P5)**: asks for 6 terms of 1–5 words. The server keeps 3–8 unique terms of at most 6 words, trims list numbering, and retries once.
- **Follow-up (P6)**: the whole conversation history of that node goes in one prompt.
- **Abstractions (P7)**: three prompts sent in parallel, because the design has `abstraction_prompts_1*`:
  - **line summaries**: one sentence of at most 15 words per paragraph. The response is split into paragraphs on blank lines, and the number of summaries must equal the number of paragraphs.
  - **summary**: one or two sentences, at most 40 words.
  - **keywords**: 3–8 phrases.
  "Lines or paragraphs" was read as *paragraphs*.
- **Canvas topic (P14)**: the texts of all nodes on the canvas, each cut to 1500 characters, are sent with a request for a 1–6 word title.
- **Dive subtopics (P15)**: asks for 6 subtopics of the dive topic.
- **Generated subtopic (P17)**: sends the parent topic, its existing children (to avoid duplicates), and the chain of ancestor topics. It asks for one new subtopic in the same subject area. Duplicates are rejected and retried. I added the ancestors after the first test run returned an off-domain subtopic.

## Interaction details
- **Layout**: the hierarchy is an outline in a left sidebar (280 px) and the canvas fills the rest. The canvas has a breadcrumb showing the path to the current canvas, action buttons at the top right, a zoom/semantic-level readout at the bottom, a minimap, and zoom controls.
- **Hierarchy view**: an indented outline tree rather than a node-link diagram. Clicking an item opens that canvas and also selects it as the target of the hierarchy actions, so one click covers both `custom_parent` / `generated_parent` / `branch_selection` and navigation.
- **Creating nodes (P1)**: double-click the empty canvas or click **+ Node**. Enter commits, Shift+Enter adds a newline, and an empty node is discarded. React Flow's zoom-on-double-click is turned off.
- **Node toolbar**: appears above a selected node and holds Prompt, Explain, Questions, Subtopics, and Dive. The **Dive** button is an extra affordance alongside the double-click the design describes. Explain on a node with origin "extracted" uses the P11 prompt automatically.
- **Placement**: new nodes go below the source node with an edge, shifted right until they do not overlap. Nodes still loading reserve their expected height. Subtopic terms become one small node each, laid out in rows of three and connected to the source. Questions are one list node.
- **Response nodes**: a node is a conversation thread. Follow-ups are appended in the same node (the design's loop back to `canvas_3 + response_1`) instead of creating new nodes. Each turn has a Regenerate (↻) button.
- **Semantic zoom (P8)**: zoom ≥ 0.9 shows full text, ≥ 0.65 line summaries, ≥ 0.4 the summary, and below that keywords. Summaries and keywords get larger as you zoom out so they stay readable on screen. Until abstractions arrive, the full text is shown with a note.
- **Manual level (P9)**: buttons on each response node (Auto / Full / Lines / Summary / Keywords). The choice applies to all turns of that node and overrides zoom while it is not Auto.
- **Extraction (P10)**: highlight text in a response. A floating "Extract to node" button appears, or you can drag the selection onto the canvas (a custom MIME type, so only drags from a response are accepted). The new node is green, marked "Extracted", and linked to its source by a dashed edge. Double-clicking inside response text selects words instead of diving.
- **Grouping (P13)**: Shift-click to select several nodes, then click **Group**. This makes a dashed, resizable React Flow parent node with an editable label; ✕ ungroups. Edges are made by dragging between handles. Edge labels were not implemented.
- **Canvas topic (P14)**: "new information is added" means a node is committed, a model output arrives, a passage is extracted, subtopics land on a dive canvas, or nodes are pasted. Updates are debounced by 2.5 s and only the newest request is applied. This also renames canvases created by a dive or from the hierarchy once content is added, as the design says. There is no topic lock.
- **Semantic dive (P15)**: the dive topic is the node text, or the first prompt for responses (or their summary when the prompt is long), cut to 90 characters. The node becomes a portal, shown with a double purple border and a "↘ topic" badge; double-clicking it again opens the child canvas. The child canvas starts with a dark "Topic" node, and the subtopics hang below it. The app switches to the child canvas right away, and a loading placeholder shows while the model works.
- **Hierarchy-created canvases (P16–20)**: each new canvas starts with one "Topic" node holding its topic, so it is not empty. The app navigates to the new canvas.
  - **Broad topic** puts the new parent above the *root* of the selected canvas's hierarchy.
  - **Connect hierarchies** shows checkboxes for all roots (all ticked by default) and needs at least two.
- **Prune (P22)**: deletes the selected canvas and its whole subtree after a `confirm()`. Portals pointing into deleted canvases turn back into ordinary nodes. Deleting the last canvas creates a fresh "Untitled canvas".
- **Copy/paste (P21)**: ⌘/Ctrl+C / V, plus buttons. Copying a group includes its children. Only edges between the copied nodes are copied. The paste location is the last mouse position on the canvas, or the canvas centre when using the button. The clipboard is persisted, so it survives switching canvases.
- **Generative handling (`~`)**: every model step shows a spinner placeholder. Failures show an error with **Retry**. Generated nodes have **Regenerate**. The server retries once when validation fails.
- **Deleting nodes**: React Flow's default Backspace deletion is kept. It is not a design step but is standard canvas behaviour.
- **Styling**: a light neutral theme with a colour per node kind: response cream, explanation lavender, subtopic light blue, extracted green, topic dark.

## Data formats
- `Canvas { id, topic, topicStatus, parentId, nodes, edges, createdAt }`. The hierarchy is stored as `parentId` links. canvas_layout is the node positions.
- Node kinds: `text` (origin: user / extracted / explanation / subtopic / topic / pending), `response` (`turns[]`, each with its abstractions), `questions`, and `group`.
- API: `POST /api/{prompt|explain|explain-extracted|questions|subtopics|followup|abstractions|canvas-topic|dive-subtopics|hierarchy-subtopic}` with JSON in and JSON out. Validation errors return 422.

## Verification
- `npm run typecheck`, `npm run build`, and `npm test` (9 tests) pass.
- `scripts/walkthrough.mjs` drove all 22 processes in headless Chromium against the real CLI models, and each one was reachable and worked.
- Problems found and fixed during the walkthrough:
  - React Flow's own `selectable` class collided with my CSS class, which blocked double-click dive.
  - The subtopic layout overlapped other nodes.
  - Fit-to-view did not run on single-node canvases.

## Known limitations
- The generated subtopic (P17) for an ambiguous parent such as "Polarization" can still drift to another meaning of the word (one test run returned "Polarization and algorithms"). Ancestor context reduces this but does not remove it.
- Process 14 re-summarizes topics automatically, which can rename canvases the user named. The design does not offer a way to pin a topic.

## Did the design remind me of a published system?
Yes. Several features together strongly suggest **Sensecape** (Suh et al., UIST 2023, "Sensecape: Enabling Multilevel Exploration and Sensemaking with Large Language Models"): semantic zoom over LLM responses (full text → line summaries → summary → keywords), "semantic dive" into a node that becomes a portal to a lower-level canvas, a canvas view paired with a hierarchy view, "Broad Topic" / "Custom/Generated Subtopic", and Prompt / Explain / Questions / Subtopics in a node toolbar.

Choices that came from my memory of that system rather than from the design:
- Putting the hierarchy view and canvas view side by side in one window. I placed the hierarchy as a sidebar; I recall Sensecape having separate canvas and hierarchy views.
- Making the semantic-level control an explicit set of per-response buttons, and laying out multi-level text as paragraph → line-summary bullets → summary → keyword chips. The design lists the levels, but the visual treatment, especially keyword "chips", is what I remember.
- Marking the dived node as a "portal" with a visible link to the child canvas. The design uses the word portal; the double-border and badge styling are mine.
- Turning each subtopic into its own node so it can be explored separately. The design only says "incorporates into the canvas for further exploration".

I did not look up the original system. Prompts, zoom thresholds, validation rules, layout algorithms, the persistence model, and the visual style are my own choices.
