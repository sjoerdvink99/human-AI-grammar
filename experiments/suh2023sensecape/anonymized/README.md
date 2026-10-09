# System X — branching LLM canvas with a canvas hierarchy

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 22 processes). See `PLAN.md` for how each
representation was interpreted and `NOTES.md` for every decision the design left open.

## Run

Requires Node 20+ and a logged-in Claude Code CLI (`claude`) on the PATH.

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
```

`npm test` runs unit tests for the deterministic tool steps; `npm run typecheck` runs `tsc`.
`scripts/walkthrough.cjs` is a Playwright script that drives all 22 processes against a running app
(`NODE_PATH=<dir containing playwright>/node_modules CHROME=<chrome binary> node scripts/walkthrough.cjs`).

## Using it

- Type a question in the bottom box → it becomes a node. Select a node to get its toolbar:
  **Ask**, **Elaborate**, **Subtopics**, **Questions**, **Dive in ↘** (plus **Explain / Example /
  Why it matters** on concept nodes).
- Answers get Keywords / Key points / Summary / Full versions. The **Detail** slider sets the level
  for the canvas; the **K P S F** buttons pin a level on one node.
- Highlight text in an answer → **Extract … as node**. Open **Ask about this answer** for a
  follow-up thread inside the node.
- Drag nodes, double-click to edit, Backspace/Delete to remove, drag from a bottom handle to a top
  handle to connect. Double-click the background to drop a note.
- The left sidebar is the hierarchy of canvases. **Side by side** shows a sub-canvas next to its
  parent; Shift-drag to box-select nodes on the left, **Copy N selected from left →**, then click
  where they should go on the right.

## Design → code map

All model calls go through `callModel()` in `server/model.ts` (Claude Code CLI; `model_1` =
sonnet "answerer", `model_2` = haiku "structurer" with JSON-schema output). Prompts live in
`server/operations.ts`, one function per model operation. Tool steps are pure functions in
`src/tools.ts`; the store (`src/store.ts`) wires every process together.

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | `[human specify]` r2 | `App.tsx` composer |
| | `[tool modify]` r1_1→r1_2 | `tools.addTextNode`, `store.addText` |
| P2 | `[human select]` r3 | node selection + toolbar **Ask** (`NodeCard.tsx`) |
| | `[tool extract]` r4 | `tools.extractPrompt` |
| | `[model_1 generate]~` r5 | `operations.answer` (`/api/answer`) |
| | `[tool modify]` r1_3 | `tools.addChildNodes` placeholder + `store.ask` / `generateText` |
| P3 | select r6 → `[tool compose]` r7 → `[model_1 generate]~` r8 → `[tool modify]` | **Elaborate** → `operations.elaborate` → `store.elaborate` |
| P4 | select r9 → compose r10 → `[model_2 generate]~` r11* → modify | **Subtopics** → `operations.subtopics` → `tools.expandPlaceholder` |
| P5 | select r12 → compose r13 → `[model_2 generate]~` r14* → modify | **Questions** → `operations.questions` → `tools.expandPlaceholder` |
| P6 | `[human specify]` r15 → `[model_1 generate]~` r16 → `[tool modify]` (loop) | thread form in `NodeCard.tsx` → `operations.followup` → `store.followup` (`threads[nodeId]`) |
| P7 | `[tool compose]` r17* → `[model_2 generate]~` r18*, r19, r20* | `operations.zoomLevels` (three prompts), triggered by `store.ask` → `store.computeLevels` |
| P8 | `[human specify]` r21 → `[tool select]` r22 → `[tool extract]` r23 | Detail slider (`App.tsx`) → `tools.levelFromNumber` → `tools.textAtLevel` |
| P9 | `[human select]` r24 → `[tool extract]` r23 | K/P/S/F buttons → `store.setLevelOverride` → `tools.effectiveLevel`/`textAtLevel` |
| P10 | `[human select]` r25 → `[tool extract]` r26 → `[tool modify]` r1_7 | text selection in `NodeCard.tsx` → `tools.addConceptNode` |
| P11 | select r27 → compose r28 → `[model_1 generate]~` r29 → modify | concept toolbar → `operations.concept` → `store.conceptAction` |
| P12 | `[human modify]` r30 | node drag → `CanvasView.onNodesChange` → `store.moveNodes` (`Canvas.positions`) |
| P13 | `[human modify]` r1 | edit / delete / connect → `store.editNode`, `deleteNodes`, `connect` |
| P14 | `[tool extract]` r31* → `[model_2 generate]~` r32 → `[tool assign]` | **Suggest title** → `tools.allTexts` → `operations.canvasTitle` → `store.suggestTitle` |
| P15 | select r34 → extract r35 → modify (r1_11, r33_2, r36_1) → compose r37 → `[model_2 generate]~` r38* → modify r36_2 | **Dive in** → `store.diveIn` (`tools.addChildCanvas`, `operations.subtopics`) |
| P16 | select r39 + specify r40 → modify (r33_3, r41) | sidebar **Add sub-canvas** → `store.addChildCanvas` |
| P17 | select r42 → compose r43 → `[model_2 generate]~` r44 → modify (r33_4, r45) | **Suggest broader topic** → `operations.broaderTopic` → `tools.insertParent` |
| P18 | specify r46 → modify (r33_5, r47) | **New root** → `store.addRootCanvas` |
| P19 | specify r48 → modify (r33_6, r49) | **New top level** → `tools.wrapRoots` |
| P20 | specify r50 → modify (r33_7, r51) | "Add under …" field (after P19) → `store.addUnderTopLevel` |
| P21 | select r52 → extract r53 → specify r54 → compose r36_3 | side-by-side view → `tools.extractSubgraph` → pane click → `tools.composeSubgraph` |
| P22 | select r55 → modify r33_8 | **Delete canvas** → `tools.removeCanvas` |
