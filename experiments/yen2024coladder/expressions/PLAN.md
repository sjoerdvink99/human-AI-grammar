# PLAN — "System X" (prompt-tree ⇄ code data-analysis assistant)

The design has no goal, descriptions, representation notes, references, or images. From the
expressions I infer: a user writes an analysis **task**, decomposes it by hand into a hierarchical
**prompt tree** of steps, a model writes **code** from it, the code and tree are kept linked
(step ↔ line mappings), the user co-edits both sides with model help (completions,
recommendations, phrase→code matching), runs the code to get **plots**, and reviews a
**history** of how tree and code changed. Medium `formal` + output `plots_1: visual*` ⇒ Python
data-analysis code (pandas + matplotlib) executed against a CSV dataset.

Plan confirmation was skipped per the experiment instructions; defaults below were taken.

## Stack (repo was empty)

- Backend: Node 20 + Express, TypeScript run with `tsx` (`server/`).
- Frontend: Vite + React + TypeScript (`client/`), plain CSS, highlight.js for Python.
- Shared deterministic tools: `shared/` (used by client; pure TS).
- Model provider: one function `callModel()` in `server/llm.ts` → `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from env.
- Execution: `python3` subprocess (pandas, matplotlib, Agg backend), timeout 60 s.
- Persistence: browser `localStorage` (session) + datasets as CSV files in `data/`.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| task | `string` | natural-language analysis goal | `client/src/state.ts` |
| prompt_tree (1–6) | `PromptTree` = root `PromptNode {id,text,children,lines?,origin,status}` | hierarchical analysis steps; nodes may carry linked code line ranges | `shared/types.ts` |
| generation_prompt | `string` | task + outline + dataset schema, built by tool | `shared/tools.ts` |
| code (1–4) | `string` | Python; `df` is preloaded | `client/src/state.ts` |
| step_mappings | `StepMapping[] {step,startLine,endLine,nodeId|null,parentId|null}` | code segments ↔ tree nodes | `shared/types.ts` |
| completion | `string` | suggested continuation of the focused step text | `client/src/App.tsx` |
| recommendations | `string[]` | 3–5 suggested next steps | `client/src/App.tsx` |
| selected_phrase | `{nodeId,text}` | substring the user selected in a step | `client/src/App.tsx` |
| correspondences | `Correspondence[] {startLine,endLine,explanation}` | code lines that implement the phrase | `shared/types.ts` |
| highlight_view | React view | code with corresponding lines highlighted | `client/src/components/CodeView.tsx` |
| plots | `string[]` (PNG base64) + stdout/stderr | execution output gallery | `client/src/components/Plots.tsx` |
| changes | `Change[] {kind,target,before,after}` | tree and code differences between two versions | `shared/types.ts` |
| history_view | React view | side-by-side tree changes + unified code diff | `client/src/components/HistoryView.tsx` |

Every `prompt_tree`/`code` version change is pushed to a version log (`versions[]`) so history can compare them.

## Transformations (process order)

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | human decompose | outline editor (Enter/Tab/Shift-Tab) | `client/src/components/TreeEditor.tsx` |
| P1 | tool_1 translate | `translateTreeToPrompt()` | `shared/tools.ts` |
| P1 | model generate~ | `generateCode()` → `/api/generate` | `server/operations.ts` |
| P2 | model decompose~ | `decomposeCode()` → `/api/decompose` (auto after generate) | `server/operations.ts` |
| P2 | tool_1 compose | `composeMappings()` | `shared/tools.ts` |
| P3 | model generate~ | `generateCompletion()` → `/api/completion` (✨ button / Ctrl+Space) | `server/operations.ts` |
| P3 | human modify | accept ghost completion into step, edit | `TreeEditor.tsx` |
| P3/P4/P7 | model modify~ | `modifyCode()` → `/api/modify` ("Update code" / on recommendation pick) | `server/operations.ts` |
| P4 | model generate~ | `generateRecommendations()` → `/api/recommend` | `server/operations.ts` |
| P4 | human select | click a recommendation chip → inserted into tree | `client/src/components/Recommendations.tsx` |
| P5 | human select | select text inside a step → "Find in code" | `TreeEditor.tsx` |
| P5 | model match | `matchPhrase()` → `/api/match` | `server/operations.ts` |
| P5 | tool_1 translate | `correspondencesToHighlights()` → highlight view | `shared/tools.ts`, `CodeView.tsx` |
| P6 | human modify | code edit mode (textarea) + Save | `CodeView.tsx` |
| P6 | tool_1 modify | `updateTreeAfterCodeEdit()` (line diff, shift/flag mappings) | `shared/tools.ts` |
| P7 | human modify → model modify~ (loop) | free tree edits → "Update code" → back to synced state; repeatable | `App.tsx` |
| P8 | tool_2 execute | `executePython()` → `/api/execute` | `server/execute.ts` |
| P9 | tool_1 extract | `extractChanges()` | `shared/tools.ts` |
| P9 | tool_1 translate | History tab | `HistoryView.tsx` |

## Images
None in the design.

## Open choices (defaults taken)
- Provider: local Claude Code CLI (swappable in `server/llm.ts`).
- Persistence: localStorage; no accounts.
- Layout: three columns — prompt tree (left), code (center), plots/history tabs (right).
- Dataset: bundled synthetic CSV + CSV upload.
- P2 is triggered automatically after P1's generation (no human step between them).
- P7's loop: each tree edit + "Update code" is one round; all rounds kept in the version log.
