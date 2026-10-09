# System X — argumentative writing planner

An AI-assisted argumentative writing system built from `design.json` (Human-AI grammar design). It supports hierarchical goal recommendation, a visual outline synchronised with a text editor, rapid draft prototyping, and revision tools ("Argumentative Sparks", alternatives, conversational refinement, dependent-goal revision).

![screenshot](docs/screenshot.png)

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. No API key is needed.

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
# or
npm start          # builds, then serves app + API on http://localhost:8787
```

Environment variables: `CLAUDE_MODEL` (default `haiku`), `MODEL_CONCURRENCY` (default 4), `MODEL_TIMEOUT_MS` (default 180000), `PORT` (default 8787).

Checks: `npm run typecheck`, `npm test` (unit tests), `npx tsx scripts/smoke.ts` (calls every model operation against a running server).

## How to use

1. Write ideas in **Text**. Select your main argument and click **✦ Recommend goals**. Pick aspects, then discussion points, then **Add to outline**.
2. The draft is generated automatically after each outline change. With **Lazy mode** on, use **Generate draft** instead.
3. Edit the outline: double-click to edit, drag a goal onto another to connect it, or use the toolbar (+ Child, ✦ Elaborate, ↑/↓, Connect to, Delete). Select your own sentence in the text and click **+ Add as my goal** to add a goal you wrote yourself.
4. Click a paragraph to see its goal highlighted in the outline, or click a goal to find its paragraph. A selected paragraph offers Direct edit, See alternatives, Refine with instruction and ⚡ Argumentative Sparks (Counterarguments, Logical weaknesses, Supporting evidence).
5. If you edit a goal that has sub-goals, the **Dependent goals** panel lists them. For each one you get replacement topics and a redrafted paragraph.
6. **Versions** restores earlier outline and draft snapshots.

## Architecture

- `server/model.ts` — `callModel(prompt)`, the single provider function. It runs `claude -p --output-format json` without `CLAUDECODE` in the environment.
- `server/prompts.ts` — one prompt builder per model operation ([tool compose]).
- `server/validate.ts` — JSON extraction and validation of every model output. Invalid output gets one retry.
- `server/index.ts` — one route per model operation.
- `src/shared/outline.ts`, `src/shared/draft.ts`, `src/shared/layout.ts` — the deterministic tool operations on the outline graph and the draft.
- `src/components/*` — the text editor, draft editor, visual outline and side panels.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Hierarchical goal recommendation | [human select] argument | `NotesEditor` selection bar → "Recommend goals" |
| | [tool compose] aspect_prompt | `server/prompts.ts#aspectPrompt` |
| | [model generate]~ aspects | `POST /api/aspects` |
| | [human select] selected_aspects | `SidePanel.tsx#RecommendPanel` step 1 |
| | [tool compose] discussion_prompts* | `prompts.ts#discussionPrompt` (one per aspect) |
| | [model generate]~ discussion_points | `POST /api/discussion-points` |
| | [human select] selected_discussion_points | `RecommendPanel` step 2 |
| | [tool compose] outline | `outline.ts#composeFromRecommendations` |
| 2 Add user-defined goal | [human modify] text | `NotesEditor` textarea |
| | [human select] user_goal | "+ Add as my goal" |
| | [tool compose] outline_2 | `App.tsx#addUserGoal` → `outline.ts#addNode` |
| | [human modify] outline_3 | drag and drop / "Connect to" in `OutlineView` (`outline.ts#reparent`) |
| 3 Visual outline editing | [human modify] | `OutlineView` (edit, add child, delete, reorder, reparent) |
| 4 Rapid draft prototyping | [tool compose] draft_prompts* | `outline.ts#draftRequestItem` + `prompts.ts#draftPrompt` |
| | [model generate]~ draft_blocks* | `POST /api/drafts` |
| | [tool compose] draft | `draft.ts#mergeBlocks`, `draft.ts#assemble` |
| | trigger | `App.tsx` auto effect (immediate) / Lazy mode + "Generate draft" |
| 5 Iterative revision | [human modify] → compose → generate → compose (loop) | outline edits mark blocks stale (`draft.ts#staleIds`) → `App.tsx#generate`; earlier rounds in the Versions menu |
| 6 Recursive elaboration | select → compose → generate → select → compose → generate → select → compose | "✦ Elaborate" → `RecommendPanel` (elaborate mode) → `/api/elaborate-aspects`, `/api/elaborate-points` → `outline.ts#attachRecommendations` |
| 7 Counterarguments | select, compose, generate, select, compose (outline_6), compose, generate, compose (draft_2) | Sparks → `CounterargumentPanel` → `/api/counterarguments` → `addNode(kind counterargument)` → `/api/drafts` |
| 8 Logical fallacies | select, compose, [model evaluate]~, select, compose, [model modify]~, select, [tool modify] | Sparks → `FallacyPanel` → `/api/fallacies` → `/api/fallacy-revisions` → `draft.ts#replaceBlock` |
| 9 Supporting evidence | as 7 | Sparks → `EvidencePanel` → `/api/evidence` → `addNode(kind evidence)` → `/api/drafts` |
| 10 Dependent revision | select, modify, [tool extract], select, compose, generate, select, [tool modify], compose, generate, [tool modify] (loop) | goal edit in `OutlineView#commitEdit` → `DependentsPanel` (`outline.ts#descendants`) → `/api/replacement-topics` → `updateNodeText` → `/api/drafts` (dependency) |
| 11 Direct edit | select, modify | "✎ Direct edit" in `DraftEditor` |
| 12 Alternatives | select, compose, generate, select, [tool modify] | "⇄ See alternatives" → `AlternativesPanel` → `/api/alternatives` |
| 13 Conversational refinement | select, [tool extract], [human specify], compose, [model modify]~ (loop) | "💬 Refine with instruction" → `RefinePanel` → `/api/refine` |
| 14 Apply refinement | select, [tool modify] | "Accept version n" in `RefinePanel` |
| 15 Text → outline sync | select, [tool match] | click paragraph → `App.tsx#focus` → `draft.ts#matchNode` |
| 16 Outline → text sync | select, [tool match] | click node → `App.tsx#focus` → `draft.ts#matchBlock` |
