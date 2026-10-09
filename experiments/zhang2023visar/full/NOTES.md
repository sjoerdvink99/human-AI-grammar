# Implementation notes

These are the decisions the design (`design.json`) did not determine, and what I chose. The design has 16 processes, a name, a goal and a description. It has **no representation descriptions, no references and no images**, so the contents of every representation were inferred.

## Stack and libraries

- **Frontend:** React 18 + TypeScript + Vite, with plain CSS. I used no UI, graph or rich-text libraries, to keep the build small and every behaviour traceable.
- **Backend:** Express 4 run with `tsx`. The design's "prompt construction backend" became the server: the client sends representations, and the server composes the prompts.
- **Model:** the Claude Code CLI, called from `server/model.ts#callModel` (the single provider function). The call is `claude -p --output-format json --model haiku --tools "" --no-session-persistence --system-prompt …`, with `CLAUDECODE` removed from the environment, run from an empty temp directory and given the prompt on stdin.
  - **Haiku** is the default because a Sonnet call took about 16 minutes in this environment, while Haiku takes 3–10 s. `CLAUDE_MODEL` overrides it.
  - Concurrency is capped at 4 parallel CLI processes, with a 180 s timeout per call.
  - I did not use `--json-schema` (structured output): a test call with it hung for many minutes. JSON is requested in the prompt and validated in `server/validate.ts`. Invalid output is retried once, and a failure reaches the UI as an error with a "Try again" button.
- **Tests:** vitest for the outline and draft tool operations, the layout, the validators and the prompt builders. `scripts/smoke.ts` calls every model endpoint in process order. I also ran a Playwright walkthrough from a scratch directory outside the repo; it is not committed.
- **Persistence:** browser localStorage holds one document: the text, outline, draft, Lazy mode and up to 30 versions. There is no server database.

## Data formats (inferred representations)

- **text:** a plain string. The design calls it a "rich-text editor"; I used a plain textarea, because the processes only need text selection.
- **outline:** a forest `{nodes, roots}`. Each node has `id, text, kind, parentId, children, evidenceType?`.
  - Kinds: `claim` (the selected argument), `aspect`, `point` (discussion point), `counterargument`, `evidence` (with ethos/pathos/logos/example), and `goal` (a writer-defined goal).
  - Kinds drive the prompt wording and the colours.
- **draft:** one block per outline node, keyed by node id, assembled in depth-first outline order.
  - Each block stores the `sourceKey` (kind + text) of the node it was generated from. A block is "stale" when the node has changed since. This is how "generation after outline edits" decides what to regenerate (process 5).
  - Only stale or missing blocks are regenerated, never the whole draft. This keeps manual edits and chosen alternatives.
- **Every node gets a paragraph,** including the claim (an introduction paragraph) and aspects (short transitional paragraphs). The design did not say which writing components exist.
- **aspects / discussion points:** string lists. Discussion points are tagged with their aspect. 4 aspects are requested, then 3 points per selected aspect, with **one prompt per selected aspect** (the design shows `discussion_prompts_1*` as a collection).
- **logical_fallacies:** `{name, explanation}[]`. An empty list is a valid verdict, shown as "No logical weaknesses found".
- **evidence_suggestions:** `{type, text}[]`. The type is enforced in code to be one of ethos/pathos/logos/example, because the design names those four.
- **dependent_nodes:** all descendants of the changed node (depth-first, with depth), extracted once when the panel opens.
- **refinement_block:** a list of rounds. Each round keeps its instruction and result, and any round can be accepted, since earlier rounds stay available for comparison.
- **counterarguments, alternatives, fallacy revisions, replacement topics:** the model is asked for 3 of each.

## Interaction and layout

- **Layout:** three columns.
  - Left: the text editor, with the planning text (collapsible) on top and the draft below.
  - Middle: the visual outline, as a left-to-right tree on a dotted canvas with curved SVG edges, and a toolbar for the selected node.
  - Right: a context panel for the active flow, with help text when idle.
- **Selecting text (processes 1 and 2):** the writer selects text in the textarea, and a selection bar shows "✦ Recommend goals" and "+ Add as my goal".
- **Process 1 result:** the selected argument becomes a new `claim` root, the selected aspects become its children, and the selected points become the aspects' children. An aspect selected without any points is still added.
- **Process 2 positioning:** a writer goal is added as an unconnected root. The writer connects it by dragging it onto another node (HTML5 drag and drop) or with the "Connect to" menu. Dropping on empty canvas makes a node top-level. Cycles are refused.
- **Process 3 operations:** edit (double-click, or ✎ Edit, then Enter to commit), add child, delete (with confirmation if it has sub-goals), move up/down among siblings, reparent.
- **Process 4/5 trigger:** a 1.2 s debounce after any outline change, unless Lazy mode is on (default off).
  - In Lazy mode, the header button "Generate draft (n)" generates the stale blocks.
  - Failed blocks are not retried automatically until the node changes or the writer clicks the button.
- **Version history:** a "Versions" dropdown (last 30 snapshots of outline and draft) lets the writer restore earlier rounds of process 5.
- **Processes 7 and 9:** new counterargument and evidence nodes are attached as children of the selected component's node. Their paragraphs are generated immediately, even in Lazy mode, because the process itself includes that generation.
- **Process 10:**
  - **Trigger:** committing a text edit on a node that has descendants opens the "Dependent goals" panel.
  - **Per dependent:** the writer clicks a dependent, gets 3 replacement topics, picks one, and the node is renamed and redrafted with a prompt noting that a parent changed.
  - **Keep as is:** marks a dependent as addressed without changing it.
  - **Loop end:** the loop ends with "Done". Only the edited node's own block is auto-regenerated; dependents are left for this panel.
- **Paragraph actions:** clicking a paragraph selects it and shows its actions: ✎ Direct edit, ⇄ See alternatives, 💬 Refine with instruction, and the ⚡ Argumentative Sparks menu (Counterarguments / Logical weaknesses / Supporting evidence). The labels come from the names in the design's process descriptions.
- **Selection sync (processes 15 and 16):** text → outline and outline → text use a yellow outline/highlight plus scroll-into-view. A block and its node share the node id, so matching is a lookup.
- **Generative states:** every generative step has a spinner, an error message with retry, and a "Regenerate" button. Results are only committed after the writer picks them.
  - Outline nodes show a status dot: green up to date, orange stale, grey no draft, pulsing blue generating.
  - Stale paragraphs are dimmed with a note.
- **Extras outside the design:** a "New" button clears the document. No other steps were added.

## Model prompts

They are all in `server/prompts.ts`. Each asks for JSON only, and includes only the representations in the state before the step.

- **Shared system prompt:** "You are the language model component of an argumentative writing assistant … reply with only the requested JSON."
- **Component drafts:** 2–5 sentence paragraphs, with wording specific to the kind:
  - claim → introduction stating the thesis;
  - aspect → transition;
  - counterargument → present, then rebut;
  - evidence → use the given appeal.
- **Draft context:** draft prompts include the full ancestor chain ("parent-node content where applicable").
- **No invented numbers:** drafts are told not to invent statistics and to use placeholders like `[statistic]`. This was my choice, to avoid fabricated facts in prototypes.
- **Fallacy prompt:** lists example fallacy types and asks for at most 4, or an empty list.
- **Refinement prompt:** includes the earlier rounds of the conversation.
- **Truncation:** long texts are truncated to bound the prompt size.

## Did the design remind me of a published system?

Yes. The design closely matches **VISAR** (Zhang et al., "VISAR: A Human-AI Argumentative Writing Assistant with Visual Programming and Rapid Draft Prototyping", UIST 2023). The terms "Argumentative Sparks", "Lazy mode", "rapid draft prototyping", "See Alternative", "Direct Edit", "Refine With Instruction", and the synchronised visual and text editors are distinctive. I did not look the system up; everything below comes from memory only.

Choices that came from that knowledge rather than from the design:

- **The outline as a left-to-right node-link graph** on a canvas, beside the text editor. I remember VISAR used a visual-programming style node editor. The design only says "visual outline editor" with a graph medium.
- **The claim → aspect → discussion-point hierarchy** in the outline, with the selected argument as the root. The design implies this (aspects followed by discussion points) but does not state the node structure.
- **Evidence nodes labelled with their persuasion type,** and counterarguments drawn as distinct (dashed, orange) edges or nodes.
- **Calling the writer's own goals "My goal" nodes** that start unconnected and are wired in by the writer. This fits the design text, but my memory of VISAR shaped the drag-to-connect interaction.

These do not come from VISAR, as far as I know: the stale-block mechanism, the Versions dropdown, the side-panel layout, the "Keep as is" option in dependent revision, placeholder statistics in drafts, the colour scheme, and all prompt wording.
