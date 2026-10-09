# NOTES — decisions the design did not determine

The design gives 22 grammar expressions and nothing else. It has no goal, system description,
process descriptions, representation descriptions, references, or images. So everything apart from
which steps exist, their order, their actors, and the media is a decision I made. Those decisions are listed below.

## Overall interpretation
- **Purpose:** an infinite canvas for exploring a topic with an LLM. I inferred this from the identifiers
  (`canvas`, `node_text`, `explain`, `questions`, `subtopics`, `zoom_level`, `semantic_level`, `hierarchy`, `dive`).
- **One application, many flows.** Processes 1–14 and 21 act on the active canvas. Processes 15–20 and 22 act
  on the canvas hierarchy. All of them share one store.
- **Hierarchy representation.** `hierarchy` is not stored as its own object. It is derived from a
  `parentId` link on each canvas, and the panel shows it as a tree outline, not as a node-link diagram.
- **Process triggers.** The design has no process descriptions, so I chose these:
  - P7 (abstractions) runs automatically after every response and every follow-up response.
  - P14 (canvas topic) runs automatically after responses while the canvas has no user-given name. The ✨ button forces it.
  - All other processes run when the user clicks a button.

## Interpretation of specific steps
- **P2 / P6 response and follow-ups.** The response is shown inside the asked node, which becomes a "Chat" node. Follow-up
  rounds are appended to the same node's `thread`, and earlier rounds are kept. This is how I implement the loop back to `response_1`.
  "Ask" sends the node's text unchanged as the prompt (`tool extract`), with the canvas topic added as context.
- **P2 "Regenerate".** It replaces the first response and keeps any follow-ups.
- **P3 / P4 / P5 output placement.** Each result becomes a new node in a column to the right of the source node,
  with a labelled edge ("explains", "question", "subtopic", "extracted"). The column shifts down to avoid overlapping other nodes.
- **P4 questions.** The prompt includes the node's latest answer, if it has one, so the questions follow the conversation.
- **P7 abstractions.**
  - There are three separate model_2 calls (`abstraction_prompts*` is a collection), run in parallel.
  - Line summaries are one per paragraph. Paragraphs are split on blank lines, then on single lines, then into
    sentence pairs, with a maximum of 12.
  - Validation forces exactly one summary per paragraph. Where the model returns too few, the paragraph's first sentence fills the gap.
  - Abstractions are computed for each exchange, including follow-ups.
- **P8 zoom thresholds.** zoom ≥ 0.75 shows full text, ≥ 0.5 line summaries, ≥ 0.3 summary, and below that keywords.
  The lower levels use bigger fonts so they stay readable when zoomed out.
  Until abstractions are ready, every level falls back to the full text.
- **P9 manual level.** This is one global "Detail" control: Auto (zoom), Full, Lines, Summary, Keywords. There is no per-node setting.
- **P10 span extraction.** Highlighting text in an answer shows an "Extract to node" popup. The new node records
  `sourceNodeId`, and an edge links it to its source.
- **P11.** "Explain" on an extracted node uses a different prompt (`explainExtracted`) that includes the source answer text.
- **P13 canvas modification.** Covers editing node text, connecting nodes with handles, and deleting nodes and edges
  (Backspace/Delete or ✕).
- **P15 Dive in.**
  - Creates a child canvas named after the node. Its seed node holds the node's text.
  - Automatically runs the subtopics step on that seed node and switches to the child canvas.
  - The source node gets a "Subcanvas" link. Clicking "Dive in" again opens the existing child instead of making a new one.
- **P17.** The model proposes one subtopic of the parent's topic that differs from the existing children, and a child canvas is created for it.
- **P18 vs P20.** The design gives no selection for either step.
  - P18 puts a new parent above the root of the *active* branch.
  - P20 makes one new parent for *all* current top-level canvases. It is shown only when there is more than one.
- **P22.** "Modify hierarchy given a branch selection" is implemented as **delete the branch**: the canvas and
  all its sub-canvases, after a confirmation dialog. Collapse/expand would also have fit the design.
- **P21 paste location.** Either the mouse position (⌘/Ctrl+V) or the right-click position ("Paste here").
  Copying keeps relative positions and the edges between the copied nodes, and gives every pasted node a new id.
  This works between any two canvases, not only parent → child.

## Model prompts and roles
- `model_1` (`sonnet`) handles answers, follow-ups, and explanations. Its system prompt asks for plain prose in 2–5
  short paragraphs without Markdown, so the text reads well inside a node.
- `model_2` (`haiku`) handles questions, subtopics, line summaries, summary, keywords, canvas topic, and hierarchy
  subtopics. It returns structured output through `--json-schema`, which is then validated server-side
  (`server/operations.mjs`): lists are cleaned, deduplicated, and capped; questions get a "?" added if missing;
  topics are capped at 60 characters; empty output is rejected.
- Item counts:
  - Questions: 4 requested, 3–5 accepted.
  - Subtopics: 5 requested, 3–6 accepted.
  - Keywords: 3–6.
  - Canvas title: 2–5 words.
  - Subtopic phrases: at most 6 words.
- CLI call options: `--tools ""`, `--no-session-persistence`, `--system-prompt …`, cwd `/tmp`, a 180 s timeout,
  and `CLAUDECODE` removed from the environment. All calls go through `callModel()` in `server/llm.mjs`.

## Libraries, data formats, persistence
- Vite + React 18 + TypeScript.
- `@xyflow/react` **v12**. v13 was the latest, but its API changed and I know v12 well.
- `zustand` with `persist` for state, stored in `localStorage` under `system-x-workspace`. After a reload, any model call
  that was still running is marked as "Interrupted".
- The backend is a dependency-free Node `http` server with one endpoint per model operation (`POST /api/model/:op`).
  Prompts are composed on the server, which also serves the built app.
- Node data shape: `{text, origin, thread: [{prompt, answer, status, abstractions}], busy, error, childCanvasId, sourceNodeId}`.
- Tests: vitest for the deterministic tools and output validation. There is also a Playwright walkthrough
  (`e2e/walk.cjs`), which needs Playwright installed separately.

## Layout and styling
- Left sidebar: the hierarchy tree, with ＋ / ✨ / 🗑 on hover, and below it forms for P18, P19, and P20.
- Top bar:
  - breadcrumbs and an editable canvas title (editing it makes the name user-owned and stops auto-naming)
  - add/copy/paste buttons
  - the Detail level control, with a readout of the zoom and the level it maps to
- Canvas: React Flow with a dotted background, controls, and a minimap. A hint line sits at the bottom.
- Node colours by origin: note = indigo, question = amber, subtopic = green, explanation = cyan, extract = purple
  (as a coloured left border).
- The node toolbar appears above the selected node and hides while that node is busy.
  Loading is shown with spinners and errors are shown inline with a retry button.
- Initial state: one empty canvas, "Untitled canvas", containing one empty node.

## Did the design remind me of a published system?
Yes. It closely matches **Sensecape** (Suh, Min, Yang, Xia; UIST 2023, "Sensecape: Enabling Multilevel
Exploration and Sensemaking with Large Language Models"). Sensecape has:
- a canvas of LLM chat nodes
- explain / questions / subtopics expansions
- semantic zoom over a response at several levels: full text, line summaries, summary, keywords
- text extraction into new nodes
- a hierarchy view where you "dive in" to sub-canvases and add parent, child, or independent canvases
- copying nodes between levels

I did not look it up. These choices came from my memory of Sensecape rather than from the design:
- The **four semantic-zoom levels**, their order (full → lines → summary → keywords), and tying them to
  canvas zoom. The design names `line_summaries`, `summary`, and `keywords` but not the mapping or the order.
- Showing the response **inside the same node**, with follow-ups in that node.
- Running abstractions **automatically after every response**, and auto-naming the canvas.
- Making **Dive in** create a sub-canvas that is pre-filled with subtopics, and keeping a link from the node to it.
- Reading P18 / P19 / P20 as "add a broader topic above", "new independent canvas", and "group canvases under a common parent".

Two things differ from what I remember of Sensecape. Sensecape's hierarchy view is a 3D/2D multilevel canvas
view, while mine is a 2D tree outline in a sidebar. And I implemented P22 as deleting a branch, which is my own guess.
