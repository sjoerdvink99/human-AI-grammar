# NOTES — decisions the design did not determine

The design gives 16 process expressions and nothing else: no name beyond "System X", no goal, no descriptions, no representation descriptions, no references and no images. Everything below is my choice.

## Overall interpretation

- **Domain.** I read the identifiers (argument, aspects, discussion points, counterarguments, logical fallacies, evidence) as an **argumentative essay writing assistant**.
- **text_1.** The writer's own source text: an assignment, notes or a stance. `argument_1` is a span the writer highlights in it. If nothing is highlighted, the whole text is used.
- **Two modes.** Processes become two modes of one app:
  - **Plan** covers P1–P3 and starts P4.
  - **Write** covers P4–P16.
  - All processes share one `outline` and one `draft`.
- **Triggers.** No process has a trigger in the design, so:
  - Panel-based processes run their first model step as soon as the writer picks the tool, because the selection is the preceding human step.
  - Later model steps run on explicit buttons.

## Data formats

- **outline (graph).** A tree `{id, kind, text, children}`. The root is the thesis (the argument). Node kinds are `thesis | aspect | point | counterargument | evidence | goal`. I chose a tree because every operation in the design is parent/child; a general graph was not needed.
- **draft (language).** An ordered list of blocks `{id, nodeId, kind, text, sourceText}`.
  - There is one block per outline node, in pre-order.
  - The thesis becomes the introduction paragraph.
  - Aspect nodes become **headings** with no model call, which is deterministic.
  - Every other node becomes one model-written paragraph.
  - `sourceText` records the node text the block was written from. This is how P5 finds stale blocks, and how P15/P16 match outline and text exactly instead of by fuzzy text search.
- **Selections (`*_focus_1`).** A `SpanSelection {blockId, start, end, text}`. A selection is clipped to one block.
  - When a span is replaced (`[tool modify]`), the stored offsets are used if the text is unchanged. Otherwise the code searches for the selected text. If it is gone, the writer is asked to select again.
- **Collections.** Aspects, points, counterarguments, evidence, alternatives, revisions and replacement topics are each `string[]`. Fallacies are `{name, quote, explanation}[]`.
- **Versions.**
  - Undo stacks (max 50) are kept for text, outline and draft.
  - Refinement rounds (P13 loop) are kept as a version list inside the panel. Any round can be accepted (P14) or refined further.
- **Persistence.** One document in `localStorage`. There is no server-side storage.

## How I interpreted specific processes

- **P2.** `user_goal_1` is a span of the (edited) source text. The writer adds it to the outline as a `goal` node under the thesis; it is drafted like a point.
- **P5.** Any outline change marks affected nodes with ● and shows an "N outline changes not yet in the draft — Update draft" banner. Update regenerates only the blocks for stale nodes. Headings update deterministically, and blocks of deleted nodes are dropped (until then they show struck through).
- **P6.** The design has no drafting step after elaboration. So the selected points are added to the outline as `point` children of the node matched to the focus. The panel then offers "Write them into the draft now", which runs P5.
- **P7 / P9.**
  - New nodes are children of the outline node matched to the focus block, so their paragraphs appear after that section.
  - One model call writes each new block.
  - Both processes share one component (`AddNodesPanel`).
- **P8.** All fallacies found are preselected. The model gives 3 revisions, and choosing one replaces the selected span. If none are found, the panel says so explicitly.
- **P10.**
  - Started from ⤵ on any outline node that has children.
  - The writer edits the node, and then all of its **descendants** are listed as dependents.
  - Picking one asks for 3 replacement texts. Choosing one updates that node and rewrites its paragraph.
  - The list stays open with updated/kept status, which is the loop. The changed parent's own paragraph is left to P5.
- **P11.** "Edit" in the selection toolbar, or ✎ on hover, turns that block into a textarea.
- **P13.** The extracted block is the whole paragraph that contains the selection. The model rewrites the whole paragraph, focusing on the selected part.
- **P15 / P16.** Selecting or clicking text highlights the outline node. Clicking a node highlights the paragraph and scrolls to it.

## Model prompts

- Prompts are in `src/server/prompts.ts`, one per operation. Each is built only from the representations in the preceding state; the draft is passed as context where a draft is present.
- There are four system prompts by role:
  - **ideation**: aspects, points, counterarguments, evidence, replacement topics.
  - **drafter**: blocks.
  - **critic**: fallacies.
  - **editor**: revisions, alternatives, refinement.
- **Counts:**
  - 6 aspects in P1, 5 in P6.
  - 4 points per aspect, 4 counterarguments, 4 evidence items.
  - 3 alternatives, 3 fallacy revisions, 3 replacement topics.
  - Paragraphs of 70–150 words.
- The evidence prompt tells the model not to invent exact statistics or citations.
- **Validation (zod, on the server):**
  - list lengths 1–10, non-empty and deduplicated;
  - every fallacy quote must actually occur in the selected passage, and others are dropped;
  - each call is retried once if it fails.

## Libraries and stack

- Vite + React 19 + TypeScript client. Express 5 server run with `tsx`. zod 4 for schemas; its JSON Schema output is passed to `--json-schema`, with the `$schema` key stripped because the CLI rejected it.
- Model calls use the `claude` CLI (`-p --output-format json --json-schema --tools "" --no-session-persistence`), with `CLAUDECODE` unset, behind `callModel()`.
- Block generation runs as one HTTP request per node, at most 6 at a time, so the client can show "Writing block k of n".
- vitest unit tests cover the deterministic tools (compose, extract, match, modify).
- No CSS framework; hand-written CSS.

## Layout and styling

- **Plan mode:** three columns — source text | Explore (argument → aspects → points, as cards with checklists) | Outline.
- **Write mode:** three columns — Outline (tree with kind badges, hover actions, stale markers) | Draft (serif, reading width) | Assistant panel (one tool at a time).
- A dark floating toolbar appears over a text selection: Elaborate, Counterarguments, Check fallacies, Find evidence, Alternatives, Refine, Edit. It is fixed to the viewport and clamped on-screen.
- The selected passage stays marked (yellow) while its panel is open. Loading and error states, with retry, are shown at every generative step.
- An "Insert example" button fills in a sample prompt (car-free city centres).

## Verification

- `npm run typecheck`, `npm test` (8 tests) and `npm run build` all pass.
- Every API endpoint was called against the real CLI.
- A scripted headless-browser walkthrough reached every process P1–P16 in the running app. It found two bugs, both fixed:
  - the toolbar was clipped behind the outline column;
  - a late-finishing panel closed a newer panel.

## Did the design remind me of a published system?

Yes. Once I read the full set of identifiers together, it strongly resembled **VISAR** (Zhang et al., "VISAR: A Human-AI Argumentative Writing Assistant with Visual Programming and Rapid Draft Prototyping", UIST 2023). As I remember it, VISAR has:

- hierarchical goal recommendation (aspects → discussion points);
- an argument graph the writer edits;
- "rapid draft prototyping" from the graph;
- "argumentative sparks" (counterarguments, evidence);
- logical fallacy checking;
- dependency updates when a parent node changes;
- synchronized editing between graph and text.

I did not look it up. These choices were influenced by that memory rather than taken from the design:

- **Argumentative-essay framing**, plus labels like "Elaborate", "Counterarguments", "Find evidence" and "Check fallacies". The identifiers point this way, but my certainty that this is an argument-writing tool came partly from recognizing VISAR.
- **Outline as a thesis → aspect → point hierarchy, with each draft block tied to one node.** This gives two-way outline↔text linking. My recollection of VISAR's node-to-paragraph synchronization made me choose per-node blocks with exact matching over fuzzy text matching.
- **P10 as "change a node, then update its descendants one by one, with suggested replacements".** My memory of VISAR's dependency handling shaped this, more than the bare expression did.
- **Reading `user_goal` as a writing goal that becomes an outline node.** VISAR talks about "writing goals"; the design only says `user_goal_1: selection language`.

Where I knowingly diverged from my memory of VISAR, I followed the design or kept things simple:

- I show the outline as an indented tree, not a node-link canvas. The design only says `graph`, and a tree was enough for every operation in it.
- I did not add any steps that are not in the expressions.
