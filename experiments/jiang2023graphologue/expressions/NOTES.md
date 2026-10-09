# NOTES: decisions the design did not determine

The design gives 19 process expressions only. It has no goal, no system or process descriptions, no
representation descriptions, no references, and no images. Everything below was my choice.

## Overall interpretation

- **What the app is for.** I read it as question answering. The answer text carries inline
  entity/relationship annotations, and each paragraph is turned into a node-link diagram. The 19
  processes are modes of one single-page app over one shared answer state.
- **Versions.** The answer is one mutable state (`state.annotatedParagraphs`) with a version counter
  (`vN` in the status bar). Versions 2–6 in the design (corrections, node expansion, paragraph
  expansion, added paragraph, trim, merge) each replace it, after which extract → translate run again.
  Earlier versions are not kept, because no step compares or reverts them.
- **Process 5's loop** ends in `annotated_paragraphs_1 …` again. I implemented it as "the new version
  becomes the current state". The user can repeat it as often as they like.

## Triggers (no process had a description)

- **P1** runs when the user submits a question.
- **P2 (correction)** runs automatically after every step that produces new model-annotated text (P1, P5,
  P6, P7). It makes one correction round with no further retries. Issues that remain are counted in the
  status bar.
- **P3 (summaries) and P4 (outlines)** run lazily: they start when the user switches Detail to
  Summary or Outline. They make one model call per paragraph, in parallel, cached by paragraph text, so
  edited paragraphs are summarized again.
- P8–P19 are direct UI interactions.

## Data formats

- **Annotation markup**: entity `[[text|e1]]`, relationship `[[phrase|e1->e2|high|low]]`. Entity ids
  are global across the answer, so the same id in two paragraphs is the same entity.
- **Paragraphs** are separated by blank lines in model output. Code fences are stripped.
- **entities**: one record per mention `{id, text, p, start, end}`, with offsets into the plain paragraph.
- **relationships**: `{id: rN, text, source, target, saliency, p, start, end}`.
- **diagrams**: `{p, nodes[{id,label}], edges[{id,label,source,target,saliency}]}`, one per paragraph.
  A node's label is its first mention in that paragraph, or else its first mention anywhere.
- **annotation_errors**: `{p, sentence, problems[]}`, one per faulty sentence. The checks are: malformed
  tag, missing saliency, self-loop, reference to an undefined entity id, and unbalanced brackets.
- **Saliency** is the "high/low" flag on each relationship. The model assigns it. "Salient only" keeps
  high edges and drops nodes that are not connected to them.
- **Outlines**: the model writes a markdown bullet list, and `translateOutline` turns it into indented
  plain text with `•` bullets.
- **Merged diagram**: the union of per-paragraph diagrams. Nodes are joined by entity id, and edges are
  de-duplicated by (source, target, label). Each node and edge records the paragraphs it comes from (used by P19).

## Model prompts (server/prompts.js)

- A shared, user-editable **annotation rules** text. It defines the markup, asks for 3–8 entities
  and at least 2 relationships per paragraph, and includes a worked example.
- **P1**: answer in 3–5 annotated paragraphs, with a system prompt that forbids markdown or preamble.
- **P2**: one prompt per faulty sentence, with the rules, the listed problems, and a glossary of
  existing entity ids. The model returns only the corrected sentence.
- **P3**: a 1–2 sentence annotated summary of each annotated paragraph, reusing its ids.
- **P4**: a markdown bullet outline of each plain paragraph.
- **P5**: the whole answer, the chosen entity, and one of three request types. The model writes one
  new paragraph, and new ids continue from the highest one in use.
- **P6**: 2–3 additional sentences for the chosen paragraph.
- **P7**: one additional paragraph that covers an aspect not yet covered.
- **Validation**: any generated text must contain at least one entity tag, otherwise the call is
  retried once and then an error is shown. Outlines must contain a list or heading line. Markup
  problems are handled by P2.

## Interaction details

- **P5 node_request (categorical)** has three choices: Explain more / Give examples / Related
  concepts. They appear in an action bar under the diagram after a node is clicked.
- **P5 compose**: the expansion is inserted as a new paragraph directly after the paragraph whose node
  was chosen. **P6** appends the sentences to the end of that paragraph. **P7** appends a paragraph at the end.
- **P8**: clicking a node highlights every mention of that entity in all paragraphs and the node in
  all diagrams. Clicking an edge highlights the relationship phrase, its two entity mentions, and the
  edge with its endpoints. Elements that do not match are dimmed. Clicking the background clears the selection.
- **P9**: drag-selecting text, or clicking an annotated word, selects a span. Every annotation that
  overlaps it is highlighted in text and graph. This is off in Raw mode.
- **P12 annotation_visibility** has three choices. Highlighted: entities get a blue chip and relations
  an orange underline (dashed when low saliency). Plain: no markup colors. Raw: the markup source.
- **P13 collapse** hides neighbours of degree 1 (leaves) around the chosen node, shows a purple `+N`
  badge, and greys out their text spans. It toggles with *Show leaves*. It is reset whenever the answer changes.
- **P14 trim** removes the entity markup and every relationship markup touching that entity, in all
  paragraphs. The words themselves stay in the text.
- **P15 merge**: click *Merge into…* and then the target node, in any diagram. All source ids are
  rewritten to the target id, and relationships that become self-loops are removed.
- **P16/P17** use one toggle button. While merged, the Detail control is disabled.
- **P18** is a checkbox per paragraph in merged view. **P19** is a hover on a paragraph in merged view.
- **Loading states**: a global spinner message for P1 and P2, a per-row spinner for P5, P6 and P7, and
  per-paragraph spinners for summaries and outlines. Errors appear in a red banner.
- **Regeneration**: press Ask again.

## Layout and styling

- A header with the question field, the Ask button, and a collapsible annotation-rules editor. Below
  it, a sticky toolbar with segmented controls and a status line (version, counts, pending work).
- Each paragraph is a card with the text on the left and its diagram on the right, in a two-column grid.
  The merged view has the paragraph list on the left and one sticky, large diagram on the right.
- **Diagram**: my own layered left-to-right layout in SVG (DFS cycle breaking, longest-path layers,
  barycentre ordering). Nodes are rounded rectangles, edges are arrows with phrase labels, and
  low-saliency edges are dashed. Labels are truncated, with the full text in a tooltip.
- Neutral GitHub-like palette and the system font.

## Libraries and stack

- Node 20 built-in `http` and no npm dependencies. The frontend is vanilla ES modules with no build
  step. The pure tool functions live in `shared/annotation.js` and are used by both browser and server.
- Tests use `node --test`, and `npm run check` does a syntax check. `tsc --checkJs` on the shared and
  diagram modules passes. It was run ad hoc and is not wired into scripts.
- No persistence: each page holds one answer.

## Verification

- 9 unit tests pass.
- A headless-browser walkthrough with real model calls exercised P1–P19, with no page errors.
  Screenshots are in `docs/`.
- In that run, collapsing the first node changed nothing, because the node had no leaf neighbours.
  The collapse logic is covered by a unit test, but the UI collapse was not checked on a node that has leaves.

## Did the design remind me of a published system?

Yes. Together these features strongly resembled **Graphologue** (Jiang et al., UIST 2023):
- LLM answers with inline entity/relationship annotations
- a correction pass for annotation errors
- one node-link diagram per paragraph
- saliency filtering
- summary and outline detail levels
- node expansion
- merging diagrams into one
- linked text-graph highlighting

As instructed, I did not look it up. Choices influenced by my memory of it rather than by the design:

- **Annotation markup in square brackets with entity ids (`eN`) and a
  high/low saliency flag on relationships.** I remember Graphologue using bracketed inline tags with
  ids and a saliency marker. My exact syntax is my own, but the overall shape (ids, plus saliency
  carried on the relationship tag) came from that memory. The design itself only names a "saliency_filter".
- **Interpreting the system as an LLM chat answer turned into per-paragraph diagrams beside the text**,
  rather than, say, a document-analysis tool. The identifiers allow both readings, and my memory decided it.
- **Correcting at sentence level** (e.g., relationships pointing to undefined entities). The design
  does say `corrected_sentences`, but the kinds of errors I check for come from what I recall about
  that system's failure modes.
- **Treating "detail view" as Full text / Summary / Outline per paragraph**, with the summary rendered as
  its own annotated diagram. The design names summaries, summary_diagrams and outlines, but placing them
  as alternative detail levels of the same paragraph rows came from that memory.
- **Merged diagram joined by shared entity ids across paragraphs.**

Purely my own choices, as far as I can tell: the layout algorithm, the visual style, the three
node-request types, lazy generation of summaries and outlines, the Raw annotation mode, and the
collapse/trim/merge interaction details.
