# NOTES — decisions not determined by the design

`design.json` gives only the five expressions. Its name is "System X". The goal, description, process descriptions, representation descriptions, references, and images are all empty. **Everything below about what the identifiers mean is my inference.**

## Meaning of representations

| id | Design gives | I chose |
|---|---|---|
| r1 | artifact language | The writer's document, plain text with paragraphs separated by blank lines |
| r2 | instruction language | A free-text request to the writing assistant |
| r3 | artifact language | The assistant's generated text: a suggestion the writer can paste |
| r4 | artifact graph | A **provenance graph**. It has prompt nodes, suggestion nodes, and sentence nodes, linked by `produced` (prompt→suggestion), `derived` (suggestion→sentence, weighted by text overlap), and `next` (reading order) |
| r5 | instruction categorical | An **analysis lens**: Rhetorical role, AI reliance, or Tone. Each lens has a fixed label set |
| r6 | artifact graph | The subgraph of all sentences plus only the assistant rounds that feed the document |
| r7 | label categorical * | Raw per-sentence labels from model_2 |
| r8 | label categorical * | Final labels after validation against the lens's set (fallback label when invalid) and deterministic rules (AI reliance: no link → `independent`; ≥90 % overlap → `verbatim`) |
| r9 | artifact graph | The labeled graph plus notes. r9_2 is the graph with a new note |
| r10 | artifact visual | An SVG node-link map. r10_2 adds a prompt overlay, r10_3 an AI-text overlay, and r10_4 note badges |
| r11/r12/r13 | selection spatial | A brushed rectangle in map coordinates. A click acts as a 6 px rectangle |
| r14 | artifact language | A free-text note |

## Process triggers (no descriptions in the design)

- **P1** runs once per assistant request and can repeat any number of times. The **Commit revision** button closes the human modify step and runs tool_1. It is enabled only when the document or the assistant log changed.
- **P2** runs automatically after each commit and whenever the lens changes. A Re-analyze button reruns it manually. A stale-response guard (`runId`) discards out-of-date model results.
- **P3, P4, and P5** are three brush **modes** on the same map ("Show prompts", "Show AI text", "Annotate"), because each starts from the same state. Escape or Clear returns from r10_2/r10_3 to r10_1.

## Interpretive choices inside steps

- **tool_1 extract.** Provenance is computed deterministically as word-bigram coverage of each sentence by each suggestion (unigrams for sentences shorter than 4 words). A sentence is `derived` at ≥ 0.25 coverage and `ai` origin at ≥ 0.7; between the two it is `mixed`, and below 0.25 it is `human`. Sentences are split with a regex.
- **r2/r3 logging.** Every generated suggestion is logged as a round, even if the writer never inserts it. Discard removes the round from the log. Regenerate replaces the suggestion within the same round and keeps a count of the replaced versions.
- **tool_2 select.** The subgraph drops rounds that no sentence derives from. The design shows r4 being reduced to r6, so I made the reduction "only rounds that contributed".
- **tool_2 compose.** Notes are carried into a new r9 onto sentences whose text is unchanged, so annotations survive re-analysis. The design does not say whether r9_2 persists across P2 reruns.
- **Note deletion** (× in the Notes list) and hovering a note to highlight its sentences are small conveniences. They are not steps in the design.
- **Assistant "Insert at cursor" / "Append"** are helpers for the human modify step. The textarea itself remains the direct-edit affordance.

## Model prompts

- **model_1 (generate):** System: "You are a writing assistant embedded in a document editor… Respond ONLY with text the writer could paste… Match the language, voice, and tense." User: `<document>…</document><request>…</request>`.
- **model_2 (assign):** System: "You are an annotator. For every sentence, assign exactly one label describing <lens description>. Allowed labels: …" User: the full document, the lens name, and a list of `id: "sentence"`. For the AI reliance lens, each line also carries the linked AI text. Structured output is enforced with `--json-schema` (labels as an enum), and `tool_2 assign` validates the result again.
- Both calls run `claude -p --output-format json --tools "" --system-prompt …` from the OS temp directory with `CLAUDECODE` unset. `CLAUDE_MODEL` can select a model; the default is the CLI default.

## Stack, data formats, persistence

- Node 20, a plain `http` server, and no runtime dependencies. The frontend is vanilla ES modules with hand-built SVG, and no framework.
- The deterministic tools are in one module (`public/tools.js`), which both the browser and `node:test` import.
- Session state is stored in the browser's `localStorage` (key `systemx.session.v1`). The server is stateless. Committed document revisions are kept in `docHistory`, but the UI does not offer compare or revert, since the design needs neither.
- API: `POST /api/generate {document, prompt} → {suggestion}` and `POST /api/assign {document, lens, items:[{id,text,linkedSuggestions}]} → {labels:[{id,label}]}`.

## Layout and styling

- Two columns. On the left: the Document card (serif textarea and Commit), then the Assistant card (prompt, suggestion card, history). On the right: the Provenance map card (lens and mode segmented controls, SVG, legend), then the Notes card.
- Map layout: a prompt lane (rounded pills P1…), then an AI-text lane (diamonds S1…), then sentence blocks flowing in reading order. Paragraph breaks start a new row. Block width is proportional to sentence length. Fill colour shows the lens label. The border shows provenance: solid dark for AI, dashed for edited AI, thin grey for the writer. Bezier links run from suggestions to the sentences derived from them, with opacity set by overlap.
- Overlays dim everything that is not related to the selection, outline related nodes and links in red, and add callout boxes below the map with the prompt or AI text. Notes appear as yellow count badges, with the full text in the tooltip and the Notes list.
- The palette is Tableau-10-like, with a muted grey/blue UI.

## Verification

`npm test` passes 5 tests covering every tool step. I also drove the app with Playwright against the real CLI: Load example → Generate → Append → Commit. The map was labeled 5/5 by the model. "Show prompts" brushing showed P1 for sentences 4 and 5, "Show AI text" showed S1, and Annotate added a note with 5 badges. Switching to the AI reliance lens re-labeled the map and kept the note. Every transformation in the design was reachable.

## Did the design remind me of a published system?

Yes. With the specific mix of steps, it reminded me most of **HaLLMark** (Hoque et al., CHI 2024, "The HaLLMark Effect: Supporting Provenance and Transparent Use of Large Language Models in Writing with Interactive Visualization"). In that system a writer works with an LLM assistant while a visualization records which prompts were issued and which parts of the text came from AI, and the writer can select parts of the visualization to inspect prompts and AI text. Process 5 also faintly suggested annotation features from provenance and sensemaking tools in general. I did not look anything up.

Choices that came from that recollection rather than from the design:

- The overall interpretation as **writing with AI-text provenance**. This drove what r1–r4 mean and the "commit a revision, then trace sentences to prompts and suggestions" approach.
- Reading P3 and P4 as "select a region of the visualization to reveal the **prompt** / the **AI-generated text** behind it". The design only says r2 and r3 are extracted from a spatial selection; the provenance reading made these natural.
- The **AI reliance** lens and the origin border encoding (AI / edited AI / writer), which follow from the provenance framing.

The rest is my own invention, not drawn from HaLLMark as far as I recall: the lens concept for r5, the model_2 sentence labeling with rule-based reconciliation, the bigram-overlap provenance measure, the lane and sentence-block layout, and brush-to-annotate with notes carried across re-analysis.
