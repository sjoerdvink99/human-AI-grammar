# Plan — System X (argumentative writing assistant)

The design (`design.json`) has 16 processes, no representation descriptions, no references and no images.
Contents of every representation are therefore inferred below. The plan was written and then followed
without waiting for confirmation, per the experiment instructions; every open choice takes the default listed.

## Stack (repository was empty)

- Frontend: React 18 + TypeScript + Vite, plain CSS, no UI library. The outline is drawn with HTML cards and SVG edges, with a hand-written tree layout.
- Backend: Express + TypeScript (run with `tsx`). It builds the prompts ("prompt construction backend") and calls the model.
- Model: `callModel()` in `server/model.ts` is the only provider function. It spawns `claude -p --output-format json --tools "" --no-session-persistence --model $CLAUDE_MODEL` (default `haiku`) without `CLAUDECODE` in the environment, runs from a temp dir, and returns the `result` text. Every model output is parsed and validated as JSON in `server/validate.ts`, with one retry.
- Persistence: the browser's localStorage (single document).
- Tests: vitest for outline operations, draft assembly, matching, prompt builders and validators.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| text | `string` | the writer's free planning text (the text editor before or beside the draft) | `src/state.ts` (`notes`) |
| argument, user_goal | `TextSpan` {start,end,text} | text the writer selected in the planning text | `src/components/NotesEditor.tsx` |
| aspect_prompt, discussion_prompts, elaboration_prompt, elaboration_discussion_prompts, draft_prompts, revised_draft_prompts, counterargument_prompt, counterargument_draft_prompts, fallacy_prompt, fallacy_revision_prompt, evidence_prompt, evidence_draft_prompts, dependency_prompt, dependency_draft_prompt, alternative_prompt, refinement_prompt | `string` built per operation | the prompt text, built only from the preceding state | `server/prompts.ts` |
| aspects, elaboration_aspects | `string[]` | 3–5 high-level aspects, each a short phrase plus a one-sentence gloss | server → `RecommendPanel` |
| selected_aspects, selected_elaboration_aspects | `string[]` | the aspects the writer checked | `RecommendPanel` |
| discussion_points, elaboration_discussion_points | `{aspect, point}[]` | 2–3 discussion points per selected aspect | `RecommendPanel` |
| selected_discussion_points, selected_elaboration_points | `{aspect, point}[]` | the points the writer checked | `RecommendPanel` |
| outline | `Outline` {nodes: Record<id, OutlineNode>, roots: id[]}; node {id, text, kind, parentId, children, evidenceType?} | the argumentation graph (a forest). Kinds: claim, aspect, point, counterargument, evidence, goal | `src/shared/types.ts`, `src/shared/outline.ts` |
| draft | `Draft` {blocks: Record<nodeId, {text, sourceKey}>} assembled in outline order | one text block per writing component (outline node) | `src/shared/draft.ts` |
| draft_blocks, revised_draft_blocks, counterargument_drafts, evidence_drafts, dependent_draft | `{nodeId, text}[]` | generated paragraphs, one per component | `/api/drafts` |
| goal_focus, counterargument_focus, fallacy_focus, evidence_focus, alternative_focus, refinement_focus, direct_edit_focus, text_focus | `nodeId` | the selected draft block or outline node | `src/App.tsx` (`focusId`) |
| outline_focus, corresponding_node, corresponding_text, parent_focus, dependent_node | `nodeId` | selection records that point into the outline or the draft | `src/App.tsx` |
| counterarguments | `string[]` | 3 opposing claims a reader might raise | `SparksPanel` |
| logical_fallacies | `{name, explanation}[]` (evaluation) | possible fallacies and why they apply | `SparksPanel` |
| selected_fallacies | `{name, explanation}[]` | the fallacies the writer checked | `SparksPanel` |
| fallacy_revisions, alternative_drafts | `string[]` | 3 replacement paragraphs | `SparksPanel`, `AlternativesPanel` |
| evidence_suggestions | `{type: ethos/pathos/logos/example, text}[]` | evidence suggestions | `SparksPanel` |
| dependent_nodes | `{id, text, depth, status}[]` | descendants of the changed node | `src/shared/outline.ts#descendants`, `DependentsPanel` |
| replacement_topics | `string[]` | 3 new topics for the affected node | `DependentsPanel` |
| refinement_block | `string`, versioned (`rounds[]`) | the block being refined in conversation | `RefinePanel` |
| refinement_instruction | `string` | the writer's revision request | `RefinePanel` |

## Transformations

| Process | Step | Actor op | Code |
| --- | --- | --- | --- |
| 1 | select argument | human select | `NotesEditor` selection bar → "Recommend goals" |
| 1 | aspect_prompt | tool compose | `prompts.aspectPrompt` |
| 1 | aspects | model generate~ | `POST /api/aspects` |
| 1 | select aspects | human select | `RecommendPanel` checkboxes |
| 1 | discussion_prompts (one per aspect) | tool compose | `prompts.discussionPrompt` |
| 1 | discussion_points | model generate~ | `POST /api/discussion-points` |
| 1 | select points | human select | `RecommendPanel` checkboxes |
| 1 | outline | tool compose | `outline.composeFromRecommendations` |
| 2 | edit text | human modify | `NotesEditor` textarea |
| 2 | select goal | human select | selection bar → "Add as my goal" |
| 2 | add node | tool compose | `outline.addNode(kind: goal)` (added as an unconnected root) |
| 2 | position/connect | human modify | drag and drop onto a parent, or "Connect to…" menu in `OutlineView` |
| 3 | edit outline | human modify | `OutlineView`: add child, delete, edit text, move up/down, drag to reparent, detach |
| 4 | draft_prompts | tool compose | `prompts.draftPrompt` (includes the ancestor chain) |
| 4 | draft_blocks | model generate~ | `POST /api/drafts` (parallel, at most 4 at a time) |
| 4 | draft | tool compose | `draft.mergeBlocks` + `draft.assemble` |
| 4 trigger | auto after outline edits (1.2 s debounce) unless Lazy mode; manual "Generate draft" button | `App.tsx` effect |
| 5 | revise outline → regenerate stale blocks → update editor | human modify / tool / model / tool | the same pipeline; only stale blocks (node text or kind changed) are regenerated; versions are kept in the Versions menu |
| 6 | select goal node → Elaborate | human select | `OutlineView` "Elaborate" button |
| 6 | elaboration_prompt / aspects / points / compose | tool, model, human, tool | `RecommendPanel` in elaborate mode, `/api/elaborate-aspects`, `/api/elaborate-points`, `outline.attachRecommendations` |
| 7 | counterarguments | select, compose, model generate, select, compose, compose, generate, compose | block menu "Sparks: Counterarguments" → `SparksPanel` → `/api/counterarguments` → nodes added → `/api/drafts` → merge |
| 8 | fallacies | select, compose, model evaluate, select, compose, model modify, select, tool modify | block menu "Sparks: Logical weaknesses" → `/api/fallacies` → `/api/fallacy-revisions` → replace block |
| 9 | evidence | as 7 | "Sparks: Supporting evidence" → `/api/evidence` |
| 10 | dependents | select node, modify, tool extract, select dependent, compose, model generate, select topic, tool modify, compose, model generate, tool modify (loop) | editing a node with descendants opens `DependentsPanel`; `outline.descendants`; `/api/replacement-topics`; `/api/drafts` |
| 11 | direct edit | human select, human modify | block menu "Direct edit" → inline textarea |
| 12 | alternatives | select, compose, generate, select, tool modify | block menu "See alternatives" → `/api/alternatives` |
| 13 | refine | select, tool extract, human specify, tool compose, model modify (loop) | block menu "Refine with instruction" → `RefinePanel` → `/api/refine` |
| 14 | apply refinement | human select, tool modify | "Accept" in `RefinePanel` |
| 15 | text → outline | human select, tool match | clicking a block → `draft.matchNode` → node highlighted |
| 16 | outline → text | human select, tool match | clicking a node → `draft.matchBlock` → block highlighted and scrolled into view |

## Open choices (defaults taken)

- Layout: three columns. Left: text editor (planning text on top, draft below). Middle: visual outline. Right: a context panel for the active flow.
- Lazy mode: off by default; a header toggle.
- Model: Claude Code CLI, `haiku` by default (`CLAUDE_MODEL` overrides it).
- Persistence: localStorage; the Versions menu keeps the last 30 draft/outline snapshots.
- No steps were added beyond the design.
