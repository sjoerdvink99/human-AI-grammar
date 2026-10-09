# System X — prompt tree ⇄ analysis code

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of `design.json`. You write an analysis task, break it by hand into a
hierarchical **prompt tree**, and a model writes Python (pandas + matplotlib) code for it. The tree
and the code stay linked: each step shows the code lines that implement it. You edit either side
with model help (completions, next-step recommendations, phrase → code matching), run the code
to get plots, and review a history of every change.

## Run

Requirements: Node 20+, `python3` with pandas, numpy and matplotlib, and the Claude Code CLI
(`claude`) logged in.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm start          # builds the UI and serves everything on http://localhost:3001
npm test           # unit tests for the deterministic tools
npm run typecheck
```

Environment variables: `CLAUDE_MODEL` (e.g. `sonnet`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PYTHON_BIN`, `PORT`.

Every model call goes through `callModel()` in `server/llm.ts`. It runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the
environment. To use a different provider, replace that one function.

## Design → code map

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | `[human decompose]` task → prompt_tree_1 | `client/src/components/TreeEditor.tsx` (outline editor) |
| 1 | `[tool_1 translate]` → generation_prompt_1 | `translateTreeToPrompt` in `shared/tools.ts` (shown in the "Generation prompt" tab) |
| 1 | `[model generate]~` → code_1 | `generateCode` in `server/operations.ts`, `POST /api/generate` |
| 2 | `[model decompose]~` → step_mappings_1* | `decomposeCode` in `server/operations.ts`, `POST /api/decompose` (runs automatically after generation) |
| 2 | `[tool_1 compose]` → prompt_tree_2 | `composeMappings` in `shared/tools.ts` |
| 3 | `[model generate]~` → completion_1 | `generateCompletion` in `server/operations.ts` (✨ button or Ctrl/⌘+Space on a step) |
| 3 | `[human modify]` → prompt_tree_3 | Accept/Tab inserts the completion into the step, which you can then edit (`TreeEditor.tsx`) |
| 3, 4, 7 | `[model modify]~` → code_n+1 | `modifyCode` in `server/operations.ts`, `POST /api/modify` ("Update code from steps") |
| 4 | `[model generate]~` → recommendations_1* | `generateRecommendations`, `POST /api/recommend` ("💡 Suggest next steps") |
| 4 | `[human select]` → prompt_tree_4 | `client/src/components/Recommendations.tsx`, `selectRecommendation` in `App.tsx` |
| 5 | `[human select]` → selected_phrase_1 | Select text inside a step, then click "Find … in code" (`TreeEditor.tsx`) |
| 5 | `[model match]` → correspondences_1* | `matchPhrase`, `POST /api/match` |
| 5 | `[tool_1 translate]` → highlight_view_1 | `correspondencesToHighlights` in `shared/tools.ts` and `CodeView.tsx` |
| 6 | `[human modify]` → code_4 | "✎ Edit code" in `CodeView.tsx` |
| 6 | `[tool_1 modify]` → prompt_tree_5 | `updateTreeAfterCodeEdit` in `shared/tools.ts` |
| 7 | `[human modify]` → prompt_tree_6 → `[model modify]~` (loop) | Edit steps freely, then "Update code from steps". Each round is kept in History. |
| 8 | `[tool_2 execute]` → plots_1* | `executePython` in `server/execute.ts`, `POST /api/execute` ("▶ Run"), `Plots.tsx` |
| 9 | `[tool_1 extract]` → changes_1* | `extractChanges` in `shared/tools.ts` |
| 9 | `[tool_1 translate]` → history_view_1 | `client/src/components/HistoryView.tsx` (History tab) |

Types for every representation are in `shared/types.ts`.
