# System X — argument writing assistant

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in `design.json`. You pick your argument in your own text. The model suggests aspects and discussion points, and you choose which ones to keep. These become an outline, and the outline is drafted block by block. You then work on the draft with tools for a selected passage: elaborate, counterarguments, fallacy check, evidence, alternatives, refine, and direct edit. Outline and draft stay linked in both directions.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # server on :8787 and Vite on http://localhost:5173
# or
npm run build && npm start   # http://localhost:8787
```

Other commands: `npm run typecheck` and `npm test`.

Optional environment variables: `CLAUDE_MODEL` (passed to `--model`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS` and `PORT`.

## Model provider

Every model step goes through `callModel()` in `src/server/model.ts`. It spawns `claude -p --output-format json --json-schema <schema> --tools "" --no-session-persistence` with `CLAUDECODE` removed from the environment. It reads `structured_output` and validates it with zod. To swap providers, replace that one function.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | human select argument | `PlanView.tsx` "Use selection as argument" |
| P1 | tool compose aspect_prompt → model generate aspects | `prompts.aspectPrompt`, `POST /api/aspects` |
| P1 | human select aspects | `PlanView.tsx` checklist |
| P1 | tool compose discussion_prompts* → model generate discussion_points* | `prompts.discussionPrompt` (one per aspect), `POST /api/discussion-points` |
| P1 | human select points → tool compose outline | `composeOutline()` in `src/shared/outline.ts` |
| P2 | human modify text → human select user_goal → tool compose outline → human modify | `PlanView.tsx` textarea, "Add selection to outline as goal" → `addGoalNode()`, `OutlineView.tsx` |
| P3 | human modify outline | `OutlineView.tsx` (edit, add, move, delete) |
| P4 | tool compose draft_prompts* → model generate draft_blocks* → tool compose draft | `App.writeDraft`, `prompts.draftBlockPrompt`, `POST /api/draft-blocks`, `composeDraft()` in `src/shared/draft.ts` |
| P5 | human modify outline → revised prompts → model generate → tool compose (loop) | `staleNodes()`, the "Update draft" banner → `App.updateDraft` |
| P6 | select goal_focus → elaboration aspects → select → discussion points → select → compose | `assist/ElaboratePanel.tsx`, `/api/elaboration-aspects`, `/api/discussion-points`, `addChildren()` |
| P7 | select focus → counterarguments → select → compose outline → draft prompts → drafts → compose draft | `assist/AddNodesPanel.tsx` (`COUNTER`), `/api/counterarguments`, `/api/draft-blocks` |
| P8 | select focus → model evaluate fallacies → select → revision prompt → model modify → select → tool modify | `assist/FallacyPanel.tsx`, `/api/fallacies`, `/api/fallacy-revisions`, `replaceSpan()` |
| P9 | same as P7 for evidence | `assist/AddNodesPanel.tsx` (`EVIDENCE`), `/api/evidence` |
| P10 | select node → modify → tool extract dependents → select → replacement topics → select → tool modify outline → dependent draft → tool modify draft (loop) | `OutlineView` ⤵ button, `assist/DependencyPanel.tsx`, `descendants()`, `/api/replacement-topics` |
| P11 | select block → human modify | `DraftView.tsx` "Edit" / ✎ |
| P12 | select focus → alternatives → select → tool modify | `assist/AlternativePanel.tsx`, `/api/alternatives`, `replaceSpan()` |
| P13 | select focus → tool extract block → human specify → model modify (loop, versions kept) | `assist/RefinePanel.tsx`, `extractBlock()`, `/api/refine` |
| P14 | select accepted refinement → tool modify | `RefinePanel.tsx` "Accept this version" → `replaceBlock()` |
| P15 | select text → tool match node | `App.onSelectSpan` / `onClickBlock` → `matchSpanToNode()` |
| P16 | select node → tool match text | `App.onSelectNode` → `matchNodeToBlock()` |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
