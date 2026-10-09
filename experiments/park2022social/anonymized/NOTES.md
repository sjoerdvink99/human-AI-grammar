# NOTES — decisions the design did not determine

`design.json` contains only five grammar expressions. It has no goal, no description (system or
process), no representation descriptions, no references, and no images; identifiers are opaque
(`r1` … `r33`). So everything about the *domain*, as well as the UI, is my choice.

## Domain and representation contents

| Decision | Choice |
|---|---|
| What the system is for | An **idea-map explorer**: brainstorm a topic as a hierarchy. I picked this because process 1 is a three-level hierarchical expansion (record → list → list per item → list per item → graphs → one visual). |
| r1 (instruction record) | Brief `{topic, context, branches 2–8, ideasPerBranch 2–5, detailsPerIdea 1–3}`; validated with zod on client and server. |
| r2* | Branch titles (2–6 words). Count enforced in code (dedupe + truncate), not just in the prompt. |
| r4*, r6* | Ideas per branch and details per idea, one sentence each (≤15 words requested). |
| r7* | One tree per branch (branch → ideas → details). |
| r8 | One SVG mind map: a topic root node with all branch trees, left-to-right. |
| r9 / r10 | The tree containing the clicked node / the node itself (id, text, path from branch root). |
| r11 | `ExpandSpec {direction: deeper/examples/questions/risks, count 1–6, guidance}`. |
| r13* → r14 | New children appended under the selected node; tree flagged `expanded`. |
| r17 | Free text written by the user ("Add my idea"), attached as a dashed "your idea" node. |
| r19* | 3 elaborations of the user's idea, attached beneath it (r20). |
| r22* (tool select) | Deterministic: up to 3 branches with the fewest nodes in the current map, kept in original order. The design gives the tool r2* and r8, so "least developed in the current picture" seemed the natural rule. |
| r24*, r26* | "Alternative take" ideas (unconventional angle) and their details. |
| r28* / r29 | A gallery of alternative branch trees below the map; "Select" pins one in the right column beside the map for comparison. Selecting does **not** replace the branch in the map — the design ends at r29 and has no step that writes it back. |
| r30 | `VariantSpec {variants 2–4, childrenPerVariant 2–5, angle: mixed/practical/bold/contrarian, guidance}`. |
| r26_2* → r32* | Each variant is a labelled set of children; each r32 tree is r9 with the node's children replaced by one variant. Shown as a gallery (r33*); no select step, as in the design. |
| Process 3 entry | The design starts process 3 from r14 (output of process 2), so "Add my idea" is only enabled on branches that have been expanded at least once; otherwise the tab explains why. |
| Shared r26 id (processes 4 & 5) | Treated as "same kind of content: alternative child items", not literally shared state; the two galleries are independent. |

## Process orchestration

- Process 1 runs per branch in a pipeline (ideas → details for each branch concurrently) rather than waiting for all r4 before composing any r5. Same steps, faster first results; partial trees are drawn as they arrive.
- r5* is **one prompt per branch** covering all of its ideas (not one per idea), to keep CLI calls to 1 + 2·branches.
- The process-1 loop (`[human modify] → r1`): editing the brief and pressing "Regenerate map from brief" creates a new **round**; all earlier rounds are kept in a *Rounds* list and can be reopened.
- Processes 2/3/5 share one selection; the Node panel has three tabs (Expand / Add my idea / Variants).
- Process 4 is triggered by an "Alternative takes" toolbar button.
- Selection and generation are disabled while process 1 is running.
- Newly added nodes get a yellow highlight ("fresh") that is cleared on the next change to that tree.
- No undo for expansions; tree versions r9 → r14 → r20 replace each other in place (the design never compares or reverts them).

## Model calls and prompts

- Provider: one function `callModel(prompt, schema)` in `server/model.ts`; spawns `claude -p --output-format json --model $CLAUDE_MODEL` with `CLAUDECODE` removed from the environment, cwd = OS temp dir, prompt on stdin. Reads `.result`.
- Default model `haiku` (speed; one map is ~9 calls). Concurrency limited to 4 CLI processes; 120 s timeout.
- Every model output is JSON validated with zod; one automatic retry on invalid output; counts truncated/deduplicated in code.
- Prompts live in `shared/compose.ts`, each built only from the representations in the preceding state (e.g. r12 from r1 + r9 + r10 + r11). The tree is serialised as an indented outline. The exact text of every composed prompt is viewable in the "Prompts" side panel.
- No streaming of tokens: progress is shown per step/branch instead.

## Stack, data formats, persistence

- TypeScript; Express backend run with `tsx`; Vite + React frontend; zod; vitest. No UI or graph library — the tree layout (`layoutTree`) and SVG rendering are hand-written.
- Trees are `TreeNode {id, text, kind, children, fresh?}`; API payloads are JSON.
- Persistence: browser localStorage (rounds, current round, brief). No server-side storage.

## Layout and styling

- Three columns: left = brief form + rounds; centre = map (scrollable, zoom −/+) with galleries below; right = node panel / pinned alternative / help / prompt inspector.
- Neutral grey UI, eight-colour palette by branch; topic and branch nodes filled, other nodes outlined; user ideas dashed on pale yellow.

## Verification

- `npm run typecheck`, `npm test` (12 unit tests on the tool steps and validation), `npm run build` all pass.
- Every model endpoint (processes 1–5) was exercised against the real CLI via curl and returned valid, schema-conforming output. The UI was built and served, but I did not drive it in a browser, so the click-throughs (select → expand / add idea / variants, alternative takes, pinning, rounds) are checked by type-checking and code reading only.

## Did the design remind me of a published system?

Not strongly, and not one I could identify with confidence. The opaque identifiers and the missing
descriptions gave little to go on. The structure (structured request → model expands into
categories → per-category generation → second-level generation → compose into graphs → visualise;
then node-level expansion, user-authored nodes, and alternative variants) looks like the
LLM-supported **mind-map / brainstorming / "tree of ideas"** tools from HCI research. Systems such
as Sensecape or Graphologue (LLM output organised as hierarchies/graphs), and design-space
exploration tools such as Luminate (dimensions → values → generated alternatives), came to mind.
I did not follow any of them specifically.

What came from that general familiarity rather than from the design:
- Choosing the brainstorming / idea-map domain at all, and calling the levels "branches → ideas → details".
- Drawing the graphs as one left-to-right mind map with a central topic node.
- The expand "directions" (deeper / examples / questions / risks) and the variant "angles" (practical / bold / contrarian), which are common moves in LLM ideation tools.
- Showing alternatives as a side-by-side gallery for comparison.

Everything else (the tool-select rule, the process-3 gating, rounds as the loop history, prompt
wording, stack) came from reading the expressions themselves or general engineering defaults.
