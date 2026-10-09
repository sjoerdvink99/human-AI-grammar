# System X — topic canvas

![Screenshot of the rebuilt app](screenshot.webp)

A canvas for exploring topics with an LLM, built from `design.json` (Human-AI grammar, 22 processes).
Write a question in a node and ask the model about it. You can get explanations, follow-up questions,
and subtopics as new linked nodes. Zoom out to read answers as line summaries, a summary, or keywords.
Highlight text to pull it out into its own node, and organise canvases into a hierarchy of topics.

## Run

```bash
npm install
npm run dev      # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm start        # build, then serve everything from http://localhost:8787
npm test         # unit tests for the tool steps and output validation
npm run typecheck
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed
from the environment). `model_1` defaults to `sonnet` and `model_2` to `haiku`. Override them with the
`MODEL_1` and `MODEL_2` environment variables. To switch to another provider, replace `callModel()` in
`server/llm.mjs`.

`e2e/walk.cjs` is a Playwright script that goes through every process against a running server.

## Design → code

| # | Process (transformations) | Code |
| --- | --- | --- |
| 1 | `[human specify]` node_text → `[tool modify]` canvas | node textarea in `src/components/TextNode.tsx`; double-click / "＋ Node" → `addNode` (`src/store.ts`, `CanvasView.tsx`) |
| 2 | `[human select]` node → `[tool extract]` prompt → `[model_1 generate]~` response → `[tool modify]` canvas | node toolbar "Ask" → `askNode` (`src/actions.ts`) → op `answer` (`server/operations.mjs`) |
| 3 | select → `[tool compose]` explanation_prompt → `[model_1 generate]~` → add node | "Explain" → `explainNode` → op `explain` |
| 4 | select → compose question_prompt → `[model_2 generate]~` questions* → add nodes | "Questions" → `questionsFor` → op `questions` |
| 5 | select → compose subtopic_prompt → `[model_2 generate]~` subtopics* → add nodes | "Subtopics" → `subtopicsFor` → op `subtopics` |
| 6 | `[human specify]` follow-up → `[model_1 generate]~` → loop back to response | follow-up field → `askFollowup` → op `followup`; rounds kept in `NodeData.thread` |
| 7 | `[tool compose]` abstraction_prompts* → `[model_2 generate]~` line_summaries*, summary, keywords* | `abstractResponse` (runs automatically after each response) → ops `lineSummaries`, `summary`, `keywords` |
| 8 | `[human specify]` zoom → `[tool select]` semantic_level → `[tool extract]` displayed_text | `levelForZoom`, `displayedText` (`src/tools.ts`), used in `ExchangeView` |
| 9 | `[human select]` manual semantic level → displayed_text | "Detail" buttons in `src/components/Toolbar.tsx` |
| 10 | `[human select]` text_span → `[tool extract]` → `[tool modify]` canvas | text selection popup in `ExchangeView` → `extractSpan` |
| 11 | select extracted node → compose → `[model_1 generate]~` → add node | "Explain" on an extracted node → `explainNode` → op `explainExtracted` |
| 12 | `[human modify]` canvas_layout | React Flow node dragging → `onNodesChange` |
| 13 | `[human modify]` canvas | edit text, connect handles (`onConnect`), delete nodes/edges (Backspace, ✕) |
| 14 | `[tool extract]` canvas_texts* → `[model_2 generate]~` canvas_topic → `[tool assign]` | `nameCanvas` (runs after responses unless the user named the canvas; ✨ next to the title forces it) → op `canvasTopic` |
| 15 | select → extract dive_topic → modify hierarchy + child canvas → compose → `[model_2 generate]~` → fill child | "Dive in" → `diveIn` → op `subtopics` |
| 16 | `[human select]` parent + `[human specify]` topic → child canvas | hierarchy "＋" → `addChildCanvas` (`HierarchyPanel.tsx`) |
| 17 | select parent → compose → `[model_2 generate]~` topic → child canvas | hierarchy "✨" → `generateChildCanvas` → op `hierarchySubtopic` |
| 18 | `[human specify]` broad topic → parent canvas | "Add a broader topic above…" → `addParentCanvas` |
| 19 | `[human specify]` topic → independent canvas | "New independent canvas" → `addIndependentCanvas` |
| 20 | `[human specify]` common topic → common parent canvas | "Group all top-level canvases…" → `addCommonParent` |
| 21 | `[human select]` nodes → `[tool extract]` subgraph → `[human specify]` paste location → `[tool compose]` | ⌘/Ctrl+C or "Copy", then ⌘/Ctrl+V at the mouse or right-click "Paste here" → `copySubgraph` / `pasteSubgraph` (`src/tools.ts`) |
| 22 | `[human select]` branch → `[tool modify]` hierarchy | hierarchy "🗑" → `deleteBranch` (`src/store.ts`) |
