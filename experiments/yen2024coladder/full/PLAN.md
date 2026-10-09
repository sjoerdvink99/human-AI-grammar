# PLAN — System X (hierarchical prompt-block programming)

Design: `design.json` (9 processes, no references, no images).

## Stack (repository was empty; default taken without waiting)

- **Frontend**: Vite + React + TypeScript, Zustand store, CodeMirror 6 (Python) for the code editor, `diff` for revision diffs.
- **Backend**: Node + Express (TypeScript via `tsx`). Every model step goes through one function, `callModel()` in `server/model.ts`, which spawns `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swapping the provider = rewriting that one function.
- **tool_2 (browser Python runtime)**: Pyodide loaded from CDN in the browser; matplotlib figures captured as PNGs.
- **Persistence**: localStorage autosave of the whole project (tree, code, history).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| task | `string` | programming task the programmer writes before decomposing | `src/types.ts`, `src/store.ts` |
| prompt_tree | `PromptTree` = `{ blocks: Record<id, PromptBlock>, rootIds }` ; block = `{id, text, children, codeEdited?, dirty?}` | hierarchy of NL prompt blocks, each linked to a code segment | `src/types.ts` |
| generation_prompt | `string` | tree serialized as `[index] (depth d) text` lines | `src/tool1/serialize.ts` |
| code | `CodeState` = `{ segments: Record<blockId, string> }` + `programText()` with `# @block <index>` markers | generated program segmented by block | `src/types.ts`, `src/tool1/program.ts` |
| step_mappings | `StepMapping[]` = `{startLine, endLine, summary}` | segments of a block's code mapped to subtask summaries | `server/prompts.ts`, `src/tool1/compose.ts` |
| completion | `string` | inline ghost-text suggestion for the block being typed | `src/components/BlockEditor.tsx` |
| recommendations | `string[]` (ordered by relevance) | suggested next-step prompts | `src/components/Recommendations.tsx` |
| selected_phrase | `{blockId, text}` | phrase selected in a prompt block | `src/store.ts` |
| correspondences | `Correspondence[]` = `{blockId, phrase, codeSnippet, score}` | prompt phrase ↔ code fragment links with relevance | `server/prompts.ts` |
| highlight_view | `HighlightView` = block phrase marks + code line ranges with scores | rendered highlights in tree and editor | `src/tool1/highlight.ts` |
| plots | `RunOutput` = `{stdout, stderr, images[]}` | output panel | `src/tool2/pyodide.ts` |
| changes | `BlockChange[]` = per-revision `{prompt before/after, code before/after}` | differences for a block across revisions | `src/tool1/history.ts` |
| history_view | rendered word/line diffs | visual diff modal with restore | `src/components/HistoryPanel.tsx` |

Revisions: every committed update to tree/code pushes a snapshot `{version, label, tree, code}` so prompt_tree_1/code_1 … prompt_tree_5/code_4 remain available for process 9.

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | human decompose | task field + block tree editor (add child/sibling, indent) | `src/components/TaskBar.tsx`, `PromptTree.tsx` |
| 1 | tool_1 translate | `serializeTree()` → generation_prompt (shown in "Prompt sent" panel) | `src/tool1/serialize.ts` |
| 1 | model generate~ | `POST /api/generate` → segments per block index | `server/routes.ts` |
| 2 | model decompose~ | "List steps" on a block → `POST /api/list-steps` returns line ranges + summaries | `server/routes.ts` |
| 2 | tool_1 compose | `composeSteps()` validates ranges, inserts child blocks, splits the segment (code text unchanged) | `src/tool1/compose.ts` |
| 3 | model generate~ | debounced `POST /api/complete` while typing at end of a block | `BlockEditor.tsx` |
| 3 | human modify | Tab accepts ghost text (Esc dismisses) | `BlockEditor.tsx` |
| 3 | model modify~ | accept triggers `POST /api/modify` (code update) | `src/store.ts` `updateCode()` |
| 4 | model generate~ | after a block is added → `POST /api/recommend` | `src/store.ts`, `Recommendations.tsx` |
| 4 | human select | click a recommendation → inserted as a block after the new one | `Recommendations.tsx` |
| 4 | model modify~ | then `updateCode()` | `src/store.ts` |
| 5 | human select | text selection inside a block | `BlockEditor.tsx` |
| 5 | model match | `POST /api/match` | `server/routes.ts` |
| 5 | tool_1 translate | `buildHighlightView()` → marks in blocks + CodeMirror decorations | `src/tool1/highlight.ts`, `CodeEditor.tsx` |
| 6 | human modify | edit the program in CodeMirror | `CodeEditor.tsx` |
| 6 | tool_1 modify | `syncFromProgram()` parses `# @block` markers, updates segments, flags blocks "edited in code" | `src/tool1/program.ts` |
| 7 | human modify | edit/add/delete/duplicate/move/indent blocks (marks dirty) | `PromptTree.tsx` |
| 7 | model modify~ | "Update code" (Ctrl/Cmd+Enter) → `POST /api/modify`; loop until satisfied | `src/store.ts` |
| 8 | tool_2 execute | "Run" → Pyodide, capture stdout + matplotlib figures | `src/tool2/pyodide.ts`, `OutputPanel.tsx` |
| 9 | tool_1 extract | `extractBlockChanges()` over snapshots | `src/tool1/history.ts` |
| 9 | tool_1 translate | diff rendering + "Restore this revision" | `HistoryPanel.tsx` |

## Open choices (defaults taken)

- Model: CLI default model for generate/modify/decompose; `haiku` for completion, recommendations and match (latency). Env-overridable.
- Layout: three columns — prompt tree (left), code editor (centre), output (right); task bar on top; history as modal.
- Triggers: completion after 800 ms typing pause with caret at end; match after a selection of ≥2 chars settles 400 ms; recommendations after each block add; code update is explicit ("Update code") except after accepting a completion / picking a recommendation, where the design says the code is updated.
