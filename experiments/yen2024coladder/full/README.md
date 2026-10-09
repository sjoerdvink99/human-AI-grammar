# System X — hierarchical prompt-block programming

![Screenshot of the rebuilt app](screenshot.webp)

An LLM-powered programming interface built from `design.json` (Human-AI grammar). Programmers organize instructions into a
tree of prompt blocks; each block is linked to a segment of generated Python code. They can refine the program through
the prompts or the code, get completions and next-step suggestions, highlight prompt↔code correspondences, inspect revision
history, and run the program in the browser.

## Run

Requires Node ≥ 20 and a logged-in [Claude Code CLI](https://claude.com/claude-code) (`claude`) on `PATH`. No API key is needed.

```bash
npm install
npm run dev          # API on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Optional env: `CODE_MODEL` (CLI model alias for generate/modify/List Steps; default: CLI default),
`FAST_MODEL` (completion, recommendations, matching; default `haiku`), `CLAUDE_BIN`, `PORT`.

Checks: `npm run typecheck`, `npm test` (unit tests of tool_1 logic), `npm run e2e` (Playwright walkthrough of all 9
processes against a running app at :8787, with real model calls).

## Using it

- Write the task at the top, then break it into blocks on the left (**Alt+Enter** new block, **+↳** sub-block,
  **Alt+←/→** outdent/indent, **Alt+↑/↓** move). Press **Generate code** / **Update code** (or Ctrl/Cmd+Enter).
- Pause while typing at the end of a block for a grey completion; **Tab** accepts it (and updates the code), **Esc** dismisses it.
- Adding a block shows **Suggested next steps**; clicking one fills the empty block (or inserts after it) and updates the code.
- Select a phrase inside a block to highlight related phrases and code lines (darker = more relevant); **Esc** or *clear* removes them.
- **List steps** on a block splits its code into commented sub-blocks.
- Edit code directly; segments are delimited by `# @block n: …` lines. A `# @block new: <prompt>` line creates a new block.
- **History** on a block shows its revisions with word/line diffs (choose A/B) and lets you restore one.
- **▶ Run** executes the program with Pyodide; printed output and matplotlib figures appear on the right.

## Design → code map

| Process | Step | Implementation |
| --- | --- | --- |
| 1 Hierarchical Code Generation | `[human decompose]` task → prompt_tree | `src/components/PromptTree.tsx`, `BlockEditor.tsx`, `src/tool1/tree.ts` |
| | `[tool_1 translate]` → generation_prompt | `serializeTree()` in `src/tool1/serialize.ts` |
| | `[model generate]~` → code | `generate()` in `src/store.ts` → `POST /api/generate` → `generateCode()` in `server/operations.ts`; `applySegments()` in `src/tool1/program.ts` |
| 2 List Steps | `[model decompose]~` → step_mappings* | `listSteps()` in `src/store.ts` → `listSteps()` in `server/operations.ts` |
| | `[tool_1 compose]` → prompt_tree_2 | `composeSteps()` in `src/tool1/compose.ts` |
| 3 Prompt Auto-Completion | `[model generate]~` → completion | `scheduleCompletion()` in `src/components/BlockEditor.tsx` → `complete()` in `server/operations.ts` |
| | `[human modify]` (Tab) | `onKeyDown` in `BlockEditor.tsx` → `acceptCompletion()` in `src/store.ts` |
| | `[model modify]~` → code_2 | `updateCode()` in `src/store.ts` → `modifyCode()` in `server/operations.ts` |
| 4 Next-Step Recommendations | `[model generate]~` → recommendations* | `fetchRecommendations()` (fired by `addSibling`/`addChild`) → `recommend()` in `server/operations.ts` |
| | `[human select]` | `src/components/Recommendations.tsx` → `selectRecommendation()` |
| | `[model modify]~` → code_3 | `updateCode()` |
| 5 Semantic Highlighting | `[human select]` phrase | `onSelect` in `BlockEditor.tsx` |
| | `[model match]` → correspondences* | `matchPhrase()` in `src/store.ts` → `match()` in `server/operations.ts` |
| | `[tool_1 translate]` → highlight_view | `buildHighlightView()` in `src/tool1/highlight.ts`; rendered by `BlockEditor.tsx` marks and `CodeEditor.tsx` decorations |
| 6 Direct Code Editing | `[human modify]` code | `src/components/CodeEditor.tsx` (CodeMirror) |
| | `[tool_1 modify]` → prompt_tree_5 | `syncFromProgram()` in `src/tool1/program.ts` via `editProgram()` |
| 7 Iterative Refinement | `[human modify]` blocks (edit/add/delete/duplicate/move/indent) | `src/tool1/tree.ts`, block toolbar in `PromptTree.tsx` |
| | `[model modify]~` (loop) | **Update code** → `updateCode()` with change flags from `serializeTree(tree, true)` |
| 8 Code Execution | `[tool_2 execute]` → plots* | `runPython()` in `src/tool2/pyodide.ts`, `src/components/OutputPanel.tsx` |
| 9 Inspect Revision History | `[tool_1 extract]` → changes* | `extractBlockChanges()` / `blockRevisions()` in `src/tool1/history.ts` over snapshots from `snapshot()` in `src/store.ts` |
| | `[tool_1 translate]` → history_view | `src/components/HistoryPanel.tsx` (diff + restore) |

Every model step goes through `callModel()` in `server/model.ts` (spawns `claude -p --output-format json` with `CLAUDECODE`
removed); replace that function to change provider.
