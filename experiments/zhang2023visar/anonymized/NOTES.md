# NOTES — decisions the design did not determine

`design.json` holds only 16 expressions. Its name is "System X". The goal, the descriptions (system-level and
per-process), the representation descriptions, the references and the images are all empty. Every identifier
is opaque (`r1` … `r63`). So everything below except the step structure itself was my choice.

## Overall interpretation

| Open question | Choice |
| --- | --- |
| What the domain is | A writing assistant that works outline-first. I chose it because the main artifacts are a `language` artifact that becomes a `graph` (P1), a second `language` artifact composed from that graph (P4), and tool `match` steps between graph and text (P15/P16). |
| r1 | The writer's **source notes**: free text, pasted or typed. |
| r9 | The **outline**: a tree with the topic as root, main ideas (sections) below it, and supporting points below those. Deeper levels are allowed. |
| r13 | The **draft**: one prose section per main idea, each linked to its outline node by id. |
| r2 | The **focus**: a span selected in the notes. It also becomes the root text of the outline. |
| r4/r5, r7/r8 | Main-idea candidates, picked with checkboxes. Then supporting-point candidates **per picked idea**, because r6 is a collection of prompts, so I used one prompt per idea. |
| r10 (P2) | A notes snippet. It is added as a child of the selected outline node, or of the root if nothing is selected, and tagged "from notes". |
| P3 vs P5 | Both edit the outline. P3 is a plain edit with no model call. When an edit changes a drafted section, the section gets a "changed" tag and an **"Update draft for N changed sections"** button runs P5. A section counts as changed when the signature of its subtree differs from the one stored when it was drafted. P5 ends in the state it started from; I read that loop as "outline and draft are back in sync". |
| P6 | **Brainstorm**: angles, then ideas per angle, then the picked ideas are collected. The design returns to `r9_1 + r13_1` unchanged, so nothing is committed. The collected ideas can be copied, and "Brainstorm again" restarts. The focus (r16) is either the selected outline item or the selected draft text. |
| P7 vs P9 | They have the same structure, so I gave them different meanings. P7 **expands** a node with new children and then redrafts the section that contains it. P9 suggests **siblings** next to a node: new sections when the node is a main idea, new points in the same section otherwise. In both, the new sections or the affected section are drafted. When no draft exists yet, only the outline changes. |
| P8 | Critique the selected passage (model **evaluate**), pick critiques, get 3 revisions (model **modify**), pick one, and it replaces the passage. |
| P10 | **Edit an item and fix the items around it.** The human edits a node (r9_8). A tool extracts the related nodes (r43*): its parent if that is not the root, its descendants, and its siblings. The human picks one (r44); the model proposes 3 revisions (r46*); the human picks one (r47), which is applied (r9_9). The model then writes a one-line **change note** (r49), which is attached to that node in the outline. The flow returns to the r43* list, and handled items are marked ✓. This is the loop. The design leaves r13 unchanged, so the draft is not touched here; the P5 "changed" mechanism shows what needs redrafting. |
| P11 | Each draft section is a plain auto-growing textarea that you type in directly. |
| P12 | **Alternative versions of a whole section**, chosen from the outline (r51 is an outline item; its section is used). |
| P13/P14 | A **rewrite playground**. The selected passage is extracted (r56). The human types an instruction (r57), and the model rewrites the *latest* version. Every version is kept in a list, because the loop goes back to the same r56 and P14 selects among the versions. P14 applies the chosen version to the draft. |
| P15 | Selecting draft text runs a word-overlap match against the points in that section. The best match is highlighted in the outline and named under the selection bar. If nothing overlaps, the section node is used. |
| P16 | Clicking an outline node finds its section. For a section node the whole section is highlighted; for a point, the sentence with the most word overlap is highlighted with a `<mark>` backdrop behind the textarea, and the view scrolls to it. |
| Instruction representations (r3, r6, r11, r14, r17, r20, r24, r27, r30, r33, r37, r40, r45, r48, r52, r58) | Built server-side by one function per model operation in `server/prompts.ts`. Each uses only the representations in the step's preceding state. They are not shown to the user. |
| Section-drafting prompts | P4, P5, P7 and P9 all draft sections, so they share one prompt template (`generateSections`). A per-step `reason` line tells the model why the section is being written. |

## Model prompts and roles

* There are three system prompts, one per model role: **GENERATOR** (ideas and prose), **CRITIC** (P8 evaluate,
  told to judge and not rewrite), and **EDITOR** (P8 modify and P13 rewrite, told to keep the voice and return only the text).
* Each call passes a JSON Schema through `--json-schema` and reads `structured_output`.
* Requested counts: 6–8 main ideas, 4–6 points per idea, 5–7 angles, 3–5 ideas per angle, 4–6 children,
  3–5 siblings, 3–6 critiques, 3 revisions, 3 node revisions, 3 alternative sections, and 1–3 paragraphs per section.
* Validation of generated output (`cleanList`) trims items, strips bullet characters, drops empty items and duplicates
  (case-insensitive), caps the list length, and raises an error on an empty result. The UI shows the error with a Retry button.
* The revise and rewrite prompts say the passage may start or end mid-sentence and must work as a drop-in replacement.
  I added this after the browser walkthrough found that a revision completed a cut-off word.
* Draft selections now snap to whole words for the same reason.

## Data formats

* `OutlineNode { id, text, children[], note?, source? }`, `DraftSection { nodeId, heading, text }`,
  `DraftSpan { nodeId, start, end, text }`, and `NodeRef { nodeId, text, relation? }` (in `shared/types.ts`).
* Spans are located again by exact text when the draft changed after the selection. If the text cannot be found, the
  flow asks the user to select it again instead of guessing.

## Stack, persistence, libraries

* The directory was empty, so I chose **Vite + React 18 + TypeScript** for the client and **Express** run with **tsx**
  for the server. There is no UI library and no state library: one React context holds the state.
* Unit tests use the `node:test` runner. The browser walkthrough (`scripts/ui-walkthrough.cjs`) uses Playwright,
  which is not a project dependency.
* The workspace (notes, topic, outline, draft, and their version histories, up to 50 each) is saved to
  **localStorage**. Undo is available for the outline and for the draft. Typing in the draft takes a history
  snapshot at most once every 4 seconds.
* Model provider: the Claude Code CLI with `CLAUDECODE` unset, `--tools ""`, and a temporary working directory.
  Up to 4 calls run in parallel for the collection steps (`MODEL_CONCURRENCY`). There is also a mock provider.

## Layout and styling

* Three columns: **Notes | Outline | Draft**. Multi-step flows open in a fourth column on the right
  (the "flow panel"). The P1 wizard replaces the outline column while it runs.
* Contextual actions appear where the selection is made:
  * Notes: a bar at the bottom of the panel.
  * Outline: small icons on the selected row (edit, add child, move, delete) and an action box below the tree.
  * Draft: a bar shown above the document.
* Candidates are cards you can click, with checkboxes for multi-select steps and radio buttons for single-select steps.
  Each model step has a "↻ Others" (regenerate) button, a spinner, and an error message with Retry.
* Styling: warm off-white background, a blue accent, yellow for highlighted matches, a serif font for the draft
  and a sans-serif font for the interface.

## Verification

* `npm run typecheck`, `npm test` (7 tests for the tool steps) and `npm run build` all pass.
* All 13 model endpoints were called with the real CLI. Each call took about 3–12 seconds.
* `scripts/ui-walkthrough.cjs` ran **all 16 processes** in headless Chromium against the real model. The last
  full run, done after the word-snapping and prompt fixes, completed every step.

## Did the design remind me of a published system?

Yes. Partway through, the structure reminded me of **VISAR** (Zhang et al., *"VISAR: A Human-AI Argumentative
Writing Assistant with Visual Programming and Rapid Draft Prototyping"*, UIST 2023). As I remember it, VISAR lets a
writer pick a topic in initial text and choose model-suggested key ideas and sub-ideas. These build a hierarchical
argument graph, from which the system generates a draft and keeps it in sync. It also links graph nodes and draft
text, critiques arguments for weaknesses, and propagates edits to dependent nodes. I did not look it up (per the
instructions); this comes from memory and may be inaccurate.

Choices that came at least partly from that memory rather than from the design:

* Reading r1 as initial text in which the user **selects the topic**, followed by a two-stage
  "main ideas → sub-points" generation. The structure of P1 allows this but does not require it.
* Reading P10 as **propagating an edit to dependent nodes** (parent, children, siblings) one at a time, and r49 as
  a short note. The structure only says extract → pick → revise → loop.
* Reading P8 as **critique, then revision**. The `model evaluate` step makes critique likely, but the
  "pick the critiques to address" step matches how I remember VISAR's argument-weakness feature.
* Reading P5 as **keeping the draft in sync with an edited outline**, and P15/P16 as two-way linking between
  outline and text.

Choices where I deliberately departed from that memory, because the design does not ask for them:

* The app is a general writing tool, not specifically for argumentative writing.
* The graph is shown as an **indented outline**, not a node-link canvas.
* Critiques are general (clarity, evidence, flow) rather than limited to logical fallacies or argument weaknesses.
* The prompts are my own.
