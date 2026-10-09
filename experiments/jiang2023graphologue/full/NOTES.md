# NOTES — decisions the design did not determine

The design (`design.json`) gives 19 processes, a goal, and a short description. It has **no representation descriptions, no references, and no images**, so everything below is my own choice.

## Stack and libraries
- **Node 20 with no dependencies.** The server uses `node:http`, the frontend is vanilla ES modules and hand-written SVG, and the tests use `node:test`. I chose this because the directory was empty and the app needs no build step. Type checking runs `tsc --checkJs` through `npx`, driven by JSDoc annotations.
- **No graph library** such as dagre, ELK, D3, or React Flow. I wrote a small layered layout myself (`graph.js`): cycles are broken by DFS, ranks come from longest paths, one barycenter sweep orders each rank, and long rows wrap. Labels are nudged to avoid collisions, and long or upward edges are bent.
- **Model provider:** the Claude Code CLI (`claude -p --output-format json --tools "" --no-session-persistence --system-prompt …`), with `CLAUDECODE` removed, `cwd` set to the OS temp directory, at most 4 concurrent calls, and a 240 s timeout. All of this lives behind `callModel()` in `server/llm.js`. The model is the CLI default unless `CLAUDE_MODEL` is set.
- **Mock model** (`MOCK_MODEL=1`): a deterministic offline stand-in for UI walkthroughs. It is not a design step.

## Data formats
- **Inline annotation syntax** (the unspecified `annotation_rules_1`):
  - entity: `[text ($N3)]`
  - relationship: `[text ($R, $Nsource, $Ntarget, $H|$L)]`
  - Saliency is `$H`/`$L`. A missing saliency defaults to `$H`.
  - Parsing is case-insensitive. Malformed tags stay as literal text.
- **Entity ids are global across paragraphs.** The model is told to reuse ids, which is what lets the merged diagram (process 16) join paragraphs "using the shared entity identifiers". Co-reference means that several spans share one id.
- **Paragraphs** are separated by blank lines. **Sentences** are split on `.!?` followed by whitespace, ignoring punctuation inside tags.
- **Relationship identity** (`relKey`): `source>target>normalized label`. The same key links an edge to its text spans.
- **Annotation errors** (process 2): an *orphan entity* is an entity id with no relationship in its paragraph; a *dangling relationship* has an endpoint id not annotated in the same paragraph. Each error is tied to the sentence where it occurs.
- **Corrected sentences:** the model returns `{"sentences":[{"index":n,"sentence":"…"}]}`. The server validates it (integer index in range, non-empty string) and drops invalid items. Correction runs **at most once per paragraph change**, so it cannot loop. Any errors that remain are shown as "n annotation issues".
- **Summary validation:** the "preserve existing ids / only high-saliency relationships" constraint is enforced in code by `sanitizeSummary`. Tags with unknown ids and `$L` relationships are stripped, and only the first paragraph is kept. The summary is re-validated at render time against the paragraph's current ids, so it stays consistent after Trim or Merge.
- **Outlines:** the model returns Markdown (`###` heading + nested `-` lists). A small safe renderer (escaped HTML; headings, nested lists, bold/italic/code) turns it into the `outlines` language view.
- **API:** one `POST /api/<op>` per model operation (`generate`, `correct`, `summary`, `outline`, `node`, `expand`, `add-paragraph`). Each request carries exactly the representations of the preceding state, and prompts are composed on the server.
- **No persistence.** All state is in browser memory. Earlier versions (`annotated_paragraphs_1…6`) are not kept, because no step compares or reverts them.

## Process triggers and orchestration
- "When a paragraph is completed" (processes 2, 3, 4): the CLI's json output is not streamed, so the whole response arrives at once. Paragraphs are then revealed one at a time, 250 ms apart. Each one "completes" and runs evaluate → (correct) → summary ‖ outline. The design's "real-time" parsing is therefore approximated per paragraph, not per token.
- After processes 5, 6, and 7 change a paragraph, processes 2, 3, and 4 rerun for that paragraph, following the design's "continues from process 5" connections. Stale results are discarded with a per-paragraph revision counter.
- Trim and Merge also apply the same edit to existing summaries, so they don't need a new model call. Both are blocked while a model update to the affected paragraph is in flight.
- **Explain/Examples** (process 5) appends the generated sentences to the paragraph that contains the selected node. In merged view, that is the first visible paragraph mentioning the entity. The "originating sentence" is the sentence of the entity's first mention in that paragraph. The prompt gets the *annotated* response so the model can reuse ids.
- **Trim** removes the entity from the selected paragraph in split view, and from all paragraphs in merged view.
- **Merge** (drag) rewrites `$N{source}` → `$N{target}` across all paragraphs. A relationship that would become a self-loop is unannotated. Drops onto a node in another paragraph's diagram are allowed.
- **Collapse:** the "leaf nodes" of X are X's neighbours whose only connection is to X. They are hidden and replaced by a "+n" badge. Their text spans and relationship spans fade to 35% opacity, and sentences that mention them fade to 50%. The button is disabled when X has no leaves. The state is per diagram scope (each paragraph, or the merged diagram).
- **Saliency filter** hides `$L` edges but keeps all nodes.
- **Summary view** shows the summary text with the simplified summary diagram. **Outline view** shows the outline with the original paragraph diagram.
- **Annotation visibility:** raw tags are shown in monospace with their ids, and they stay hoverable.

## Layout, styling, interaction
- A sticky header has the question box (Ctrl/⌘+Enter submits) and three example questions. A sticky control bar holds the segmented toggles (Split/Merged, All/High saliency) and the annotation checkbox.
- **Split view:** one card per paragraph, with text on the left (tabs, text, "Tell me more", status) and its diagram on the right. **Merged view:** the text cards stack on the left, each with a "show in diagram" checkbox, and one sticky, scrollable merged diagram is on the right.
- Diagrams run top-down. Nodes are white rounded boxes with blue outlines. Edges are grey arrows with orange labels, and low-saliency edges are dashed and paler. In the text, entities have a blue underline and wash, and relationships have a dashed orange underline.
- Highlighting: hover is transient, click pins. Co-references (same id) light up in every paragraph and diagram, and hovering a relationship also tints its endpoints. Paragraph hover in merged view marks its nodes green.
- The node toolbar appears above the diagram where the node was clicked: Explain · Examples · Collapse/Expand · Trim · ×. Dragging a node more than 5 px starts a merge, and the drop target is outlined green. Re-renders are deferred while a drag is in progress.
- Loading states: a timer while the answer is generated, spinners on the Summary/Outline tabs and next to paragraph notes, and a disabled "Tell me more" / toolbar while a paragraph is updating. A toast reports merges and blocked actions.

## Model prompts
All prompts are in `public/lib/prompts.js`, one per model operation. They share `ANNOTATION_RULES`, which has the syntax, the rules (same-paragraph relationships, no orphans, no nesting, fluent prose without tags, no Markdown), and a worked example. The initial prompt asks for 2–4 paragraphs, one aspect each, with ids continued across paragraphs. Expansion prompts give the next free id (`$N{max+1}`).

## Verification
- `npm test`: 9 unit tests pass. They cover the parser, error detection, sentence replacement, trim, merge, summary sanitisation, diagram build/filter/merge/collapse/layout/render, the Markdown renderer, JSON validation, and prompt contents.
- `npm run typecheck`: clean.
- A scripted browser walkthrough (Playwright, kept outside the repo) ran against the **real Claude CLI** and reached every process: 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, with no page errors. Process 2 did not fire in that run because the model's annotations had no errors. Its model step was exercised directly against the real CLI through `/api/correct` with a deliberately broken paragraph, and end to end in the UI with the mock model. Screenshots are in `docs/`.

## Did the design remind me of a published system?
Yes. It strongly resembles **Graphologue** (Peiling Jiang, Jude Rayan, Steven P. Dow, Haijun Xia; *"Graphologue: Exploring Large Language Model Responses with Interactive Diagrams"*, UIST 2023). That system turns LLM answers into node-link diagrams in real time using inline entity/relationship annotations produced through prompting. I did not consult it; everything below is from memory and may be imprecise.

Choices that came from that knowledge rather than from the design:
- **The annotation syntax** `[text ($N1)]` / `[text ($R, $N1, $N2)]` with `$H`/`$L` saliency markers. I recall Graphologue using a bracketed `$N`/`$R` notation very much like this. The design only says "inline entity, relationship, and saliency annotations".
- **Global entity ids reused for co-reference** and as the merge key across paragraph diagrams. The design implies shared ids in process 16, but the id scheme itself is from memory.
- **The overall layout** of one diagram beside each paragraph, with a merged whole-response diagram as the alternative view.
- **Placing Explain/Examples (plus Collapse and Trim) on the selected node.** The design names the operations, and "Trim", "Collapse", and "Tell Me More" come from the design itself. The toolbar-on-node placement is how I remember the original working.
- **Correction prompts that point at the specific sentences with errors**, and correcting once per completed paragraph. The design describes the trigger; the "once, per sentence" scoping is partly informed by memory.

Choices that are *not* from Graphologue as far as I know: the zero-dependency stack, the hand-written layered layout (I believe the original used an existing React graph/layout library), the JSON correction format, the summary sanitisation rules, the per-paragraph pipeline orchestration and revision counter, the visual styling, and the Claude Code CLI as provider.
