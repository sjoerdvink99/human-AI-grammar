# NOTES — decisions the design did not determine

`design.json` gives only six grammar expressions with opaque identifiers (`r1`…`r25`). The goal,
the overall description, the process names and descriptions, the representation descriptions, the
references and the images are all empty. So almost everything about *what* the system is for had
to be chosen. Only the structure (roles, media, actors, operations, connections) was given.

## 1. Domain (the biggest decision)

| Decision | Choice | Why it fits the structure |
| --- | --- | --- |
| What the system is | A workspace for **reviewing a pool of documents against a rubric** (peer review of submissions) | A record plus a collection of texts are decomposed into instructions and extracted selections, then human scoring against the record, then a drafted, edited, approved and "executed" text |
| r1 (artifact record) | A rubric / review form: title + criteria `{id, name, description, scale{min,max}}` | Process 5 scores r5 "against" r1, which gives the numeric evaluation collection r15 |
| r2 (artifact language)* | The submitted documents `{id, title, text}` | — |
| r3 (instruction language)* | Review questions derived from the rubric criteria | An "instruction" produced by decomposing r1 |
| r4 (selection language)* | Verbatim evidence spans per question per document, with character offsets | "Selection" = a reference into r2, so spans are **validated to be exact substrings** and the rest are dropped |
| r5 / r6 | The chosen document / the chosen review question | — |
| r7 / r8 (visual) | r7 = document with highlighted evidence; r8 = SVG minimap of evidence positions per question | The design gives two visuals and no further detail |
| r9 | A passage the reviewer selects in the document | — |
| r10 / r11 (numeric) | Vectors for the passage and for each document | — |
| r12 / r13 | Cosine similarity per document / a sorted bar chart | — |
| r14 | A model explanation of the passage in the context of the document | — |
| r15 (evaluation numeric)* | One integer score per rubric criterion, via sliders | — |
| r16 (artifact language)* | A **review bank** of example reviews, each tagged with a recommendation | Something tool_3 can match against a categorical instruction |
| r17 / r18 (selection)* | Spans marked as strengths / weaknesses | Two parallel selection collections |
| r19 (instruction categorical) | Recommendation: accept / minor revision / major revision / reject | — |
| r20* / r21* | Matched example reviews / 3 candidate drafts | — |
| r22_1 → r22_2 | The chosen draft and the reviewer's edited version; both kept | The design keeps both in the next state |
| r23 (evaluation numeric) | Share of words changed (word-level edit distance ÷ the longer length) | A tool comparing r22_1 and r22_2, the only things in its input state |
| r24 (evaluation categorical) | approve / reject | — |
| r25 | The final submitted review: saved on the server and downloaded as Markdown | "tool execute" read as submitting / exporting |

## 2. Model steps

* **Provider**: Claude Code CLI behind `server/model.js#callModel({role, system, prompt, schema})`.
  It uses `--json-schema` for structured output (with a fallback that parses JSON from the result
  text), `--tools ""`, `--no-session-persistence`, `--system-prompt`, and removes `CLAUDECODE`
  from the environment.
* **model_1 vs model_2**: these are separate configurations. model_1 = `sonnet`
  (decompose, extract, explain, draft); model_2 = `haiku` (encoder).
* **model_2 "translate" to numeric**: the CLI has no embedding endpoint. model_2 therefore acts as
  a *facet encoder*: it scores each text from 0 to 1 on a fixed list of 24 research-content facets
  (`server/model2.js#FACETS`). Vectors are cached per text, so r11 is not recomputed for unchanged
  documents. To use a real embedding model, replace `embedTexts()`.
* **Extract is non-generative** (`[model_1 extract]` has no `~`). The prompt asks for verbatim
  quotes, and the code keeps only quotes that occur in the document (whitespace-tolerant match).
  The stored span is always the document's own text.
* **Prompts** (all in server/model1.js and server/model2.js):
  - decompose: rubric criteria + document titles/openings → 2–3 questions per criterion, each tied to a valid criterion id.
  - extract: questions + one document (truncated to 30k chars) → up to 3 verbatim quotes per question; one call per document, 3 run in parallel.
  - explain: document + passage → 120–200 words on what the passage claims, how it fits the document, and what to check.
  - draft: recommendation + marked strengths/weaknesses + matched example reviews → 3 distinct drafts of 150–300 words that use only the marked points.
  - encode: facet list + texts → one vector per text, with the count and length validated.
* Process 1 runs as a server-side background job that the UI polls (`/api/state` includes the job status).
* Generative steps show loading states. Explanations and drafts can be regenerated. Drafts are
  never committed without the human select / modify / approve steps.

## 3. Triggers and flow (no process descriptions were given)

* P1 runs on the **Analyze pool** button, which is also available after editing the rubric or documents.
* P2 runs on clicking a document and a question. Rendering is immediate and client-side.
* P3 and P4 run from a floating toolbar that appears when text is selected in the document, and
  can be re-run from the Passage tab.
* P5 is the Scores tab. Untouched sliders are not saved, so partial scoring is possible.
* P6: the strengths and weaknesses come from the same toolbar. **Generate drafts** runs
  tool_3 and then model_1 in sequence (the matched exemplars are shown). **Approve & submit**
  records r24 and immediately runs tool_1 execute. **Reject draft** discards r22 and returns to
  the drafts. This is a UI convenience, not a loop in the grammar.
* tool_1 appears in four steps (two translates, evaluate, execute). I kept it as a single client
  module, `public/tool1.js`, for traceability. tool_2 and tool_3 are server-side functions.
* tool_3 matching: bank items with the same recommendation come first, ranked by TF-IDF
  overlap with the marked spans; top 3 are kept.
* P2–P6 state (selected passage, marks, drafts) is held in memory per document in the browser.
  Shared state (r1, r2, r3, r4, r15, r16, r25) is persisted on the server.

## 4. Stack, layout, styling, data

* Node 20 + Express 4. Vanilla ES-module frontend with no build step. SVG charts drawn by hand. No other libraries.
* Persistence: a single JSON file, `data/state.json`, git-ignored and seeded on first run. **Reset sample data** restores the seed.
* Seed content: a 4-criterion workshop rubric, 4 short fictional submissions, and 8 example reviews (2 per recommendation). I wrote all of it for this build.
* Layout: three columns. The left column holds rubric, documents, Analyze, and review questions grouped by criterion with evidence counts. The centre holds the document title, the evidence minimap and the highlighted document in a serif reading style. The right column has tabs: Passage, Scores, Review, Review bank.
* Styling: a neutral warm-grey background, one blue accent, yellow for the selected question's evidence, faint grey for other evidence, green and orange underlines for strengths and weaknesses.
* Documents are added by pasting text or loading a .txt/.md file. There is no PDF parsing.
* Validation: rubric (ids unique, max > min), score ranges, recommendation values, at least one marked span before drafting, and approval required before the server accepts a final review.

## 5. Verification

* `npm test`: 5 tests covering the tools (span location, cosine match, exemplar retrieval, edit score, renderers) and the whole API with mocked models (including rejecting out-of-range scores and unapproved reviews).
* A live run against the real CLI: P1 produced 12 questions and 80 validated evidence spans for 4 documents in about 1 minute. Similarity, explanation and drafts each took 8–30 s.
* `scripts/ui-walkthrough.mjs` drove processes 2–6 in headless Chromium against the live backend: select document and question, select a passage, compare, explain, score, mark spans, recommend, generate drafts, choose, edit, approve, download. There were no page errors. Every transformation in the design can be reached in the UI.

## 6. Did the design remind me of a published system?

Not strongly enough to name one system with confidence. With every label removed, the structure
was compatible with several domains: grant or paper reviewing, grading essays against a rubric,
hiring (a job description plus résumés), or legal and contract review. I picked **peer review of
submissions** because of the record → decompose into instructions → extract selections pattern,
followed by scoring against the record and a drafted, human-approved text.

The pattern loosely resembles the family of research-paper **reviewing-support tools** in HCI
that I know about. These include systems that scaffold novice reviewers by highlighting where a
paper addresses review criteria and that help draft review comments. Examples are ReviewFlow-style
AI scaffolding for peer review, and meta-review assistants such as MetaWriter, which highlight
review content and generate meta-review drafts. Choices influenced by that general knowledge
rather than by the design:

* reading the domain as peer review, and r19 as the four-level accept / minor / major / reject recommendation;
* turning rubric criteria into checkable review questions, and highlighting evidence in the paper per question;
* framing r16 as a bank of example reviews used as style and structure exemplars;
* the Summary / Strengths / Weaknesses / Recommendation structure of the seed reviews and of the drafts the prompt asks for.

The rest came from the grammar structure itself or from my own defaults rather than from a
specific system. That includes the facet encoder for model_2, the minimap, the edit-share score
for r23, the approve-then-export behaviour, and the layout.
