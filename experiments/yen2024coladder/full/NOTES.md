# NOTES — decisions the design did not determine

The design (`design.json`) fixes the 9 processes, their representations, actors and the triggers described in
plain language. Everything below I chose myself.

## Stack and libraries

| Decision | Choice |
| --- | --- |
| Application shape | Single-page web app + small Node API. Vite + React 19 + TypeScript on the frontend, Express 5 (run with `tsx`) on the backend. |
| State management | One Zustand store (`src/store.ts`) holding `task`, `prompt_tree`, `code`, revision snapshots and per-process transient state. |
| Persistence | Zustand `persist` → `localStorage` (task, tree, code, snapshots). No server-side storage, no accounts. "New" clears it. |
| Code editor | CodeMirror 6 with `@codemirror/lang-python` (syntax highlighting, line decorations for highlights). |
| Diffs | `diff` (jsdiff): word diff for prompts, line diff for code. |
| tool_2 (browser Python) | Pyodide 0.28.3 loaded lazily from the jsDelivr CDN; packages auto-loaded from imports; matplotlib forced to AGG, `plt.show` no-op, figures collected as PNG data URLs after the run. Runs on the main thread (no worker, no timeout/stop button). |
| Model provider | `callModel()` in `server/model.ts` spawns `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed, cwd = OS temp dir, prompt on stdin. Aborts kill the child process when the HTTP request closes. |
| Model choice per op | generate / modify / List Steps: CLI default model (`CODE_MODEL` env to override). Completion, recommendations, match: `haiku` (`FAST_MODEL`) for latency. |
| Output validation | Every model op asks for a JSON object, which is extracted from the reply (fences tolerated) and validated by hand-written validators; one automatic retry with the validation error appended. |
| Tests | Vitest unit tests for all tool_1 logic; a Playwright script (`tests/e2e/walkthrough.mjs`) that drives all 9 processes in a real browser with real model calls. |

## Data formats

| Representation | Format chosen |
| --- | --- |
| prompt_tree | `{ blocks: Record<id, {id, text, children[], flag?, codeEdited?}>, rootIds[] }`. Stable random ids; flags `new`/`edited`/`moved` and `codeEdited` record changes since the last generation. |
| generation_prompt | One line per block in pre-order: `[index] (depth d) text`; with change flags for modify: `[3] (depth 1) {edited} {code edited by programmer} text`. Indices are 1-based pre-order positions and are mapped back to ids by tool_1. |
| code | `Record<blockId, segment>`; the program shown/run is the pre-order concatenation, each segment preceded by `# @block <index>: <first line of prompt>` and separated by a blank line. A parent's own code comes before its children's. |
| step_mappings | `{startLine, endLine, summary}` over the numbered lines of the block's segment. Gaps are attached to the following step so the children reproduce the segment exactly (code_1 stays unchanged, as the design requires). |
| completion | The model returns the full block text; the suffix after the typed prefix is the completion (avoids spacing errors). Single line, ≤160 chars. |
| recommendations | `{text, relevance 0..1}[]`, deduplicated, sorted by relevance, max 5; relevance shown as a bar under each suggestion. |
| correspondences | `{block, phrase, code, score}`; tool_1 drops any whose phrase is not found in the block text and whose code cannot be located in the program (whitespace-insensitive line match). |
| highlight_view | Character ranges per block (rendered as `<mark>` in a mirror layer behind the textarea) + scored program lines (CodeMirror line decorations, opacity ∝ score); the selected phrase gets an outline. |
| changes / history_view | Revisions of one block = deduplicated (text, segment) pairs across snapshots; changes = consecutive differing pairs. Snapshots are recorded after generate, update, List Steps, direct edits (coalesced within 15 s), and restores. |
| plots | `{stdout, error?, images[], durationMs}`. |

## Interaction details and triggers

- **Process 1**: the task is a single-line field in the header and is *not* sent to the model (the design's generate step only sees the tree and generation_prompt). The tree starts with one empty block. "Generate code" is the primary button; it becomes "Update code" once code exists.
- **Process 2**: "List steps" button on each block (enabled when its segment has ≥2 non-blank lines). Generated children are inserted *before* any existing children; the parent's segment becomes empty.
- **Process 3**: completion is requested after 800 ms without typing, only when the caret is at the end of the text and the text has ≥3 characters; shown as grey ghost text; Tab accepts, Esc/blur/typing dismiss. Accepting immediately triggers `[model modify]` (falls back to generate if there is no code yet).
- **Process 4**: "after a new prompt block is added" is implemented literally: every human add (Alt+Enter, +, +↳, "Add top-level block") requests recommendations for that block's position; a previous request is aborted. Picking one fills the new block if it is still empty, otherwise inserts it after; then code is updated and recommendations refresh for the newly added block. Blocks created by List Steps or `# @block new:` do not trigger it.
- **Process 5**: triggered by any text selection of ≥2 characters inside a block that stays unchanged for 450 ms; no button. Highlights clear on Esc, "clear", or any change to the tree/code.
- **Process 6**: edits in the editor sync 700 ms after typing stops (or on blur). Propagation to prompt blocks is deterministic: changed segments mark their block "code edited" (and are preserved by the next modify), removed markers merge code into the previous block, and a `# @block new: <prompt>` line creates a new prompt block. The editor is read-only while a model call changes the code.
- **Process 7**: tree edits do not regenerate automatically; the "Update code" button gets a yellow ring when there are pending changes (also Ctrl/Cmd+Enter in a block). Deleted blocks' prompts are passed to the model so it can remove their code. The model returns only the segments that change.
- **Process 8**: "▶ Run" in the header; output panel on the right shows figures first, then stdout, then errors.
- **Process 9**: "History (n)" button per block opens a modal with a timeline; A/B pickers choose which two revisions to diff (default: last two); "Restore this revision" sets that block's prompt and code segment back and records a new snapshot (the design mentions "recover earlier iterations" in the description).
- Concurrency: only one code-changing model call at a time; completions, recommendations and matching run concurrently and are cancellable.
- Errors appear in a dismissible red bar; completion failures are silent.

## Layout and styling

- Three columns: prompt tree (left, with recommendations below the tree), code editor (centre, with a collapsible "Serialized prompt tree sent to the model" panel), output (right). Header holds the task field and the Generate/Update, Run and New buttons.
- Blocks are cards indented 18 px per depth level, with a numeric index matching the `# @block n` markers, badges for change flags, a line count, and a toolbar shown on hover/focus. The focused block's code segment gets a blue left rule in the editor and scrolls into view.
- Neutral light theme, system font, blue accent, yellow for semantic highlights, green/red diff colours.

## Model prompts

All prompts are in `server/operations.ts`, one per model operation:
generate (`generateCode`), modify (`modifyCode`, shared by processes 3, 4, 7), decompose (`listSteps`), completion (`complete`),
recommendations (`recommend`), match (`match`). Each has a system prompt describing the tree serialization and program-marker
formats, task-specific rules, and the exact JSON shape; the user prompt contains only representations from the preceding state.
Generated code is told it runs in Pyodide (no `input()`, no network, use `print` and matplotlib without `savefig`).

## Deviations / additions worth noting

- `[model match]` is implemented with an LLM prompt (not an embedding model), as it is not marked generative but nothing else is specified.
- Restore in the history view, the `# @block new:` marker, and the change flags are implementation details serving steps already in the design; no new grammar steps were added.
- Known limits: model latency (≈3–8 s per call through the CLI) makes completions feel slow; Python runs on the UI thread, so an infinite loop freezes the tab.

## Did the design remind me of a published system?

Yes. Part way through reading it (hierarchical prompt blocks linked to code segments, "List Steps", next-step recommendations,
semantic highlighting between prompts and code) I recognized it as very likely **CoLadder** (Yen et al., "CoLadder: Supporting
Programmers with Hierarchical Code Generation in Multi-Level Abstraction", 2023/UIST 2024). I did not look it up, and I only remember the
paper in outline, not its interface details or prompts.

Choices that probably came from that memory rather than from the design:
- Putting the block tree and the code editor side by side, and highlighting the focused block's code segment in the editor
  (my memory of CoLadder linking blocks to code by position/hover).
- Treating each block as owning a contiguous code segment, with parent blocks before their children.
- Block-level toolbar operations (add sub-block, delete, move) styled as cards in an outline.

Everything else (marker-comment format, JSON schemas, prompts, triggers and delays, the change-flag protocol for regeneration,
Pyodide, CodeMirror, history modal with A/B diff, `# @block new:` and the colour scheme) is my own choice and not taken from the paper.
