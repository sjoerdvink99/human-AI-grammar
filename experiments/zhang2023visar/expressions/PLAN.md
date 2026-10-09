# PLAN — System X (argumentative writing assistant)

The design (`design.json`) has 16 unnamed processes, no goal, no descriptions, no
representation descriptions, no references and no images. Read together, the
processes describe an **argumentative essay writing assistant**: the writer picks
a claim from their own text, the model proposes aspects and discussion points,
these become an outline (a tree), the outline is drafted block by block, and
then the draft is worked on with span-level tools (elaborate, counterargue, check
fallacies, add evidence, propagate parent changes, direct edit, alternatives,
refine) while outline and draft stay linked in both directions.

Per the experiment instructions I take my own defaults and do not wait for confirmation.

## Stack

- One package. **Vite + React + TypeScript** client (`src/client`), **Express + TypeScript** server run with `tsx` (`src/server`), shared types and deterministic tools in `src/shared`.
- All model steps go through **one function** `callModel()` in `src/server/model.ts`, which spawns `claude -p --output-format json --json-schema … --tools "" --no-session-persistence` with `CLAUDECODE` removed from the environment and reads `structured_output`. Swap provider by replacing that function.
- Outputs validated with **zod** on the server before they reach the client.
- State persisted to `localStorage` (single document). Tests with **vitest** for deterministic tools.

## Representations (inferred; the design gives no descriptions)

| id | type | contents | file |
| --- | --- | --- | --- |
| text | `string` (versioned) | writer's source text: topic, prompt or rough notes containing their position | `src/client/state.ts` |
| argument | `string` | span of text chosen as the central claim | `state.ts` (plan state) |
| aspect_prompt | `string` | prompt built from text + argument | `src/server/prompts.ts` |
| aspects | `string[]` | 5–8 aspects/angles from which to discuss the argument | `PlanView.tsx` |
| selected_aspects | `string[]` | aspects the writer ticked | `PlanView.tsx` |
| discussion_prompts | `string[]` | one prompt per selected aspect | `prompts.ts` |
| discussion_points | `{aspect, points[]}[]` | 3–5 concrete discussion points per aspect | `PlanView.tsx` |
| selected_discussion_points | `{aspect, point}[]` | points the writer ticked | `PlanView.tsx` |
| outline | `Outline` tree (versioned) | nodes `{id, kind, text, children}`; kinds: thesis, aspect, point, counterargument, evidence, goal | `src/shared/outline.ts` |
| user_goal | `string` | span of edited text added as a goal node | `PlanView.tsx` |
| draft_prompts / revised_draft_prompts | `string[]` | one prompt per outline node needing a block | `prompts.ts` |
| draft_blocks / revised_draft_blocks | `{nodeId, text}[]` | paragraph per node; aspect nodes become headings (deterministic) | `src/shared/draft.ts` |
| draft | `Draft` = ordered blocks `{id, nodeId, kind, text, sourceText}` (versioned) | the essay | `draft.ts` |
| *_focus (goal, counterargument, fallacy, evidence, alternative, refinement, text, direct_edit) | `SpanSelection {blockId, start, end, text}` | span the writer selected in the draft | `DraftView.tsx` |
| parent_focus / outline_focus | node id | node selected in the outline | `OutlineView.tsx` |
| elaboration_aspects / elaboration_discussion_points | `string[]` / `{aspect, points[]}[]` | as in planning, scoped to the focus | `assist/ElaboratePanel.tsx` |
| counterarguments | `string[]` | counterarguments to the focus | `assist/CounterPanel.tsx` |
| logical_fallacies | `{name, quote, explanation}[]` | evaluation of the focus | `assist/FallacyPanel.tsx` |
| fallacy_revisions | `string[]` | 3 rewrites of the focus fixing the selected fallacies | `FallacyPanel.tsx` |
| evidence_suggestions | `string[]` | evidence (data, examples, studies) supporting the focus | `assist/EvidencePanel.tsx` |
| dependent_nodes / dependent_node | node refs | descendants of an edited node | `assist/DependencyPanel.tsx` |
| replacement_topics | `string[]` | replacement texts for a dependent node consistent with the new parent | `DependencyPanel.tsx` |
| dependent_draft | `string` | regenerated block for that node | `DependencyPanel.tsx` |
| alternative_drafts | `string[]` | 3 alternative phrasings of the focus | `assist/AlternativePanel.tsx` |
| refinement_block | `string[]` versions | block containing the focus; each refinement round adds a version | `assist/RefinePanel.tsx` |
| refinement_instruction | `string` | writer's instruction | `RefinePanel.tsx` |
| corresponding_node / corresponding_text | node id / block id | highlight links | `App.tsx` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| P1 | human select argument | highlight in source text → "Use as argument" (`PlanView`) |
| P1 | tool compose aspect_prompt; model generate aspects | `POST /api/aspects` → `prompts.aspects`, `callModel` |
| P1 | human select aspects | checkbox list |
| P1 | tool compose discussion_prompts; model generate points | `POST /api/discussion-points` (one model call per aspect, parallel) |
| P1 | human select points; tool compose outline | `composeOutline()` in `src/shared/outline.ts` |
| P2 | human modify text; human select user_goal; tool compose; human modify outline | editable text, "Add selection to outline as goal" → `addGoalNode()`; outline editor |
| P3 | human modify outline | `OutlineView` (edit, add, delete, move) |
| P4 | tool compose draft_prompts; model generate blocks; tool compose draft | `POST /api/draft-blocks` + `composeDraft()` |
| P5 | human modify outline; compose revised prompts for changed nodes; generate; compose (loop) | "Update draft from outline" → `staleNodes()` + `/api/draft-blocks` + `composeDraft()` |
| P6 | select goal_focus → elaboration aspects → select → points → select → compose into outline | `ElaboratePanel`, `/api/elaboration-aspects`, `/api/discussion-points`, `addChildren()` (nodes become stale → P5) |
| P7 | select focus → counterarguments → select → compose outline_6 → prompts → drafts → compose draft_2 | `CounterPanel`, `/api/counterarguments`, `addChildren()`, `/api/draft-blocks`, `composeDraft()` |
| P8 | select focus → model evaluate fallacies → select → revision prompt → model modify revisions → select → tool replace | `FallacyPanel`, `/api/fallacies`, `/api/fallacy-revisions`, `replaceSpan()` |
| P9 | same as P7 with evidence | `EvidencePanel`, `/api/evidence` |
| P10 | select node → edit → extract dependents → select one → replacement topics → select → modify outline → dependent draft → replace block (loop over dependents) | `DependencyPanel`, `descendants()`, `/api/replacement-topics`, `/api/draft-blocks` |
| P11 | select block → direct edit | double-click/"Edit" on a block → textarea |
| P12 | select focus → alternatives → select → replace span | `AlternativePanel`, `/api/alternatives`, `replaceSpan()` |
| P13 | select focus → extract block → specify instruction → model modify (loop, versions kept) | `RefinePanel`, `/api/refine` |
| P14 | select accepted version → replace block | `RefinePanel` "Accept this version" |
| P15 | select text → tool match → highlight node | `matchSpanToNode()` |
| P16 | select node → tool match → highlight text | `matchNodeToBlock()` |

## Open choices and defaults

- Layout: two modes, **Plan** (source text | ideation | outline) and **Write** (outline | draft | assistant panel). Selection toolbar floats over the draft.
- Draft granularity: one block per outline node; thesis → introduction paragraph; aspect → heading (no model); other nodes → paragraph. This makes outline↔draft matching deterministic.
- Versions: undo stacks for text, outline and draft; refinement versions kept in panel.
- Model: whatever the local Claude CLI defaults to; override with `CLAUDE_MODEL`.

No images were given; no extra steps were added to the design.
