# PLAN — implementing "System X" from design.json

The design gives only five grammar expressions: no goal, no description, no representation
descriptions, no references, no images. Everything below that names *content* is inferred from the
structure alone and is my recommended default (taken without waiting, per the experiment brief).

## Interpretation

The structure of process 1 is a three-level hierarchical expansion of a structured request:

record → expand into a list (level 1) → per item, a prompt → generate (level 2) → prompts → generate
(level 3) → assemble one graph per level‑1 item → render all graphs as one picture → the human edits
the request and the loop starts again.

I read this as an **idea-map explorer**: the user fills a brief (topic, context, breadth settings), the
model expands it into *branches*, each branch into *ideas*, each idea into *details*; the result is a
forest of trees drawn as one mind-map. Processes 2, 3 and 5 act on one tree via a node the user
clicks; process 4 regenerates alternative versions of some branches for comparison.

## Stack (repository was empty)

- TypeScript everywhere. Backend: Node + Express (`server/`), run with `tsx`.
- Frontend: Vite + React (`web/`), no UI library; SVG drawn by hand (own tidy-tree layout).
- Shared types and the deterministic `tool` steps in `shared/` (used by both sides, unit-tested).
- Model provider: one function `callModel()` in `server/model.ts`, which spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Outputs are
  validated with zod; one retry on invalid JSON.
- Tests: vitest. Persistence: in-memory in the browser + localStorage (no database).

## Representations

| id | type (role medium) | contents (inferred) | file |
|---|---|---|---|
| r1 | instruction record | `Brief { topic, context, branches(2–8), ideasPerBranch(2–5), detailsPerIdea(1–3) }` | shared/types.ts, web/BriefForm.tsx |
| r2* | artifact language | branch titles (strings) | shared/types.ts `Round.branches` |
| r3* | instruction language | one idea prompt per branch | shared/compose.ts `composeIdeaPrompts` |
| r4* | artifact language | ideas, grouped per branch | server/ops.ts |
| r5* | instruction language | one detail prompt per branch (covering its ideas) | shared/compose.ts `composeDetailPrompts` |
| r6* | artifact language | details per idea | server/ops.ts |
| r7* | artifact graph | one `TreeNode` tree per branch (branch → ideas → details) | shared/graph.ts `composeTrees` |
| r8 | artifact visual | SVG mind map of all trees around the topic | web/MapView.tsx |
| r9 | artifact graph | the tree containing the clicked node | web/App.tsx state `selection` |
| r10 | selection language | the clicked node (id + text + path) | web/App.tsx state `selection` |
| r11 | instruction record | `ExpandSpec { direction: deeper/examples/questions/risks, count, guidance }` | web/NodePanel.tsx |
| r12 | instruction language | expansion prompt | shared/compose.ts `composeExpandPrompt` |
| r13* | artifact language | new child texts | server/ops.ts `generateChildren` |
| r14 | artifact graph | tree with new children attached | shared/graph.ts `attachChildren` |
| r15 | artifact visual | re-rendered map, new nodes highlighted | web/MapView.tsx |
| r16 | selection language | clicked node in an expanded tree | web/NodePanel.tsx |
| r17 | artifact language | the user's own idea text | web/NodePanel.tsx |
| r18 | instruction language | build-on-user-idea prompt | shared/compose.ts `composeBuildOnPrompt` |
| r19* | artifact language | elaborations of the user's idea | server/ops.ts |
| r20 | artifact graph | tree with user node + elaborations | shared/graph.ts `attachUserIdea` |
| r21 | artifact visual | re-rendered map | web/MapView.tsx |
| r22* | artifact language | branches chosen by the tool (least developed, up to 3) | shared/graph.ts `selectBranchesForAlternatives` |
| r23*, r25* | instruction language | alternative idea / detail prompts | shared/compose.ts |
| r24*, r26* | artifact language | alternative ideas / details | server/ops.ts |
| r27* | artifact graph | alternative branch trees | shared/graph.ts |
| r28* | artifact visual | gallery of alternative tree drawings next to r8 | web/AlternativesPanel.tsx |
| r29 | artifact visual | the alternative the user picks, pinned beside the map | web/AlternativesPanel.tsx |
| r30 | instruction record | `VariantSpec { variants(2–4), angle: practical/bold/contrarian/mixed, guidance }` | web/NodePanel.tsx |
| r31 | instruction language | variants prompt | shared/compose.ts `composeVariantsPrompt` |
| r26_2* | artifact language | alternative child sets for the node | server/ops.ts `generateVariants` |
| r32* | artifact graph | one variant tree per child set | shared/graph.ts `composeVariantTrees` |
| r33* | artifact visual | gallery of variant trees | web/VariantsPanel.tsx |

## Transformations

| process | step | actor op | implementation |
|---|---|---|---|
| 1 | r1 → r2* | model expand~ | `POST /api/p1/expand` → `ops.expandBrief` |
| 1 | → r3* | tool compose | `composeIdeaPrompts` |
| 1 | → r4* | model generate~ | `POST /api/p1/ideas` (one call per branch) → `ops.generateIdeas` |
| 1 | → r5* | tool compose | `composeDetailPrompts` |
| 1 | → r6* | model generate~ | `POST /api/p1/details` (one call per branch) → `ops.generateDetails` |
| 1 | → r7* | tool compose | `composeTrees` (client) |
| 1 | → r8 | tool translate | `layoutMap` + `<MapView>` |
| 1 | → r1 (loop) | human modify | edit `<BriefForm>` and press "Regenerate map"; earlier rounds kept in a round switcher |
| 2 | r7* → r9 + r10 | human select | click a node in the map |
| 2 | → r11 | human specify | "Expand" form in `<NodePanel>` |
| 2 | → r12 | tool compose | `composeExpandPrompt` |
| 2 | → r13* | model generate~ | `POST /api/p2/expand-node` |
| 2 | → r14 | tool compose | `attachChildren` |
| 2 | → r15 | tool translate | `<MapView>` |
| 3 | r14 → r16 | human select | click a node in a tree that has been expanded in process 2 |
| 3 | → r17 | human specify | "Add my idea" textarea |
| 3 | → r18 | tool compose | `composeBuildOnPrompt` |
| 3 | → r19* | model generate~ | `POST /api/p3/build-on` |
| 3 | → r20 | tool compose | `attachUserIdea` |
| 3 | → r21 | tool translate | `<MapView>` |
| 4 | r2* + r8 → r22* | tool select | `selectBranchesForAlternatives` |
| 4 | → r23* | tool compose | `composeAltIdeaPrompts` |
| 4 | → r24* | model generate~ | `POST /api/p4/alt-ideas` |
| 4 | → r25* | tool compose | `composeDetailPrompts` |
| 4 | → r26* | model generate~ | `POST /api/p1/details` (same op as r6, alternative inputs) |
| 4 | → r27* | tool compose | `composeTrees` |
| 4 | → r28* | tool translate | `<TreeThumb>` gallery |
| 4 | → r29 | human select | click "Pin" on a gallery card |
| 5 | r7* → r9_2 + r10_2 | human select | click a node in the map |
| 5 | → r30 | human specify | "Variants" form in `<NodePanel>` |
| 5 | → r31 | tool compose | `composeVariantsPrompt` |
| 5 | → r26_2* | model generate~ | `POST /api/p5/variants` |
| 5 | → r32* | tool compose | `composeVariantTrees` |
| 5 | → r33* | tool translate | `<TreeThumb>` gallery |

## Images
None in the design.

## Open choices (defaults taken)
- Provider: local Claude Code CLI, model `haiku` by default (env `CLAUDE_MODEL` overrides) for speed.
- Persistence: localStorage only.
- Layout: left column brief form + round history; centre map; right column node panel / galleries.
- No steps added beyond the design.
