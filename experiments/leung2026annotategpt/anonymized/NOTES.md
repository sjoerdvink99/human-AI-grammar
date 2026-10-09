# NOTES — decisions the design did not determine

`design.json` gives six process expressions and nothing else: no name beyond "System X", no goal,
no system or process descriptions, no representation descriptions, no references, no images.
The identifiers are opaque (`r1` … `r28`). Almost everything about *what* the application is
therefore had to be decided by me. The decisions are listed below.

## 1. What the system is (interpretation of the identifiers)

| id | design type | what I made it |
| --- | --- | --- |
| r1 | artifact language | a document: PDF, .txt/.md file, pasted text, or a built-in sample essay |
| r2* | artifact visual | rendered page images |
| r3 | artifact language | the document's full text with `[[page N]]` markers |
| r4* | artifact record | word records `{i, text, page, x, y, w, h, line}` |
| r5* | artifact spatial | freehand ink strokes (pen or highlighter) |
| r6* | artifact spatial | strokes grouped into one user annotation |
| r7* | artifact language | the list of confirmed annotation purposes |
| r8 | selection spatial | the clicked ink group |
| r9* | label categorical | mark type per stroke: underline / strikethrough / circle / highlight / margin / freeform |
| r10* | artifact visual | crop of the page around the mark, ink drawn on it |
| r11 | artifact language | the words under the mark |
| r12* | artifact language | the sentences containing the marked words |
| r13* | artifact language | 3 model-suggested purposes, each with a one-sentence explanation |
| r14 | instruction language | the purpose the reader confirms (picked, edited, reused or typed) |
| r15* | artifact record | model-found passages `{quote, page, reason}` |
| r16* | artifact record | AI annotations anchored to word indices and line rectangles, with a status |
| r17* | artifact visual | SVG overlays of AI annotations drawn in the same style as the reader's mark |
| r18, r22 | selection spatial | the clicked AI annotation |
| r19, r23 | artifact language | its quote (and the model's reason) |
| r20 | evaluation categorical | accept / reject (clicking again resets to pending) |
| r21* / r17_2 | | the annotation list with updated status / re-rendered overlays |
| r24 | artifact language | the reader's note |
| r25 | artifact record | note record `{id, annotationId, quote, note, page, purpose, created}` |
| r26 | artifact visual | an overview bar of the whole document showing user and AI marks and the viewport |
| r27 | selection spatial | a clicked mark or position on the overview bar |
| r28 | artifact visual | the main view scrolled to that place with a fading highlight ring |

## 2. Triggers and flow (no process descriptions were given)

- Process 1 `tool compose` runs 900 ms after the last stroke, and immediately when switching to Select.
- Grouping rule: strokes join the previous group when on the same page, started < 1.5 s after the group's last stroke, and within 40 page units of its box.
- Process 2 starts when a group is clicked in Select mode. assign, extract, match and model_1 run straight away with no further click. The **Regenerate** button reruns model_1.
- Process 3 starts automatically when a purpose is confirmed (r14 → r7_2). **Find more** on a purpose reruns model_2 and adds new, de-duplicated results.
- Processes 4 and 5 share one inspector panel opened by clicking an AI annotation (on the page or in the sidebar list).
- Process 6 is always visible as a bar between the pages and the sidebar.
- Modes: Pen / Highlighter / Select with keyboard shortcuts P / H / V. Esc closes the inspector. Ctrl/Cmd+Z undoes the last stroke. Undo is a convenience on r5 and not a separate design step.
- Rejected AI annotations are hidden unless "show rejected" is ticked.
- Confirming a new purpose for a group that already had one creates a new purpose. The earlier purpose and its annotations stay.

## 3. Tool step algorithms

- **assign** (geometric classifier): a highlighter stroke is `highlight`. A stroke outside the text column is `margin`. A closed loop (end-to-start distance < 25% of path length) is `circle`. A flat stroke is `strikethrough` if its mean y crosses the middle of the words and `underline` if it is below them. Anything else is `freeform`.
- **extract**: the words covered depend on the label (nearest line above an underline, words intersecting a strike or highlight, word centres inside a circle polygon, whole lines beside a margin mark). The crop is limited to 700 px wide.
- **match (context)**: the sentence boundaries around each marked word, at most 4 sentences.
- **match (anchoring)**: normalised token sequence search. An exact match is used first, then the best window with ≥ 75% token agreement. The stated page breaks ties. A result is discarded if it overlaps the source mark or an existing annotation for the same purpose by more than half. Quotes that cannot be located are counted and reported ("n quote(s) not located").
- The AI annotation style copies the most frequent label in the source group.

## 4. Model calls and prompts

- One provider function: `callModel()` in `server/model.ts` runs `claude -p --output-format json --append-system-prompt …`. The prompt goes in on stdin, `CLAUDECODE` is removed from the environment, the timeout is 180 s and `MODEL_NAME` is optional.
- model_1 and model_2 have separate system prompts (`server/prompts.ts`).
- model_1 input: mark types, marked text, context, existing purposes, and the crop PNG(s). The crops are written to a temp directory that the CLI can read with only the Read tool allowed. They can be turned off with `MODEL_IMAGES=off`. Output: `{"suggestions":[{purpose, explanation}]}`, with purposes as short imperatives of at most 15 words.
- model_2 input: the purpose, the source quote (to exclude), and the full text r3. Output: `{"passages":[{quote, page, reason}]}` with up to 8 verbatim quotes of 3–40 words. All other tools are disallowed for model_2.
- **Deviation:** the design puts r4* and r2* in model_2's state. I send only r3. The word records and page images are used by the deterministic match and translate steps that follow, because sending every word box or page image would be very large.
- Validation: JSON is pulled out of the reply (code fences tolerated) and checked for shape. Bad entries are dropped. An error is returned if nothing valid remains. The UI shows loading spinners and error messages.

## 5. Stack, data and layout

- Vite + React 19 + TypeScript frontend, Express 4 backend run with `tsx`, `concurrently` for dev, pdfjs-dist 5 for PDFs (lazy-loaded), and vitest for unit tests of the tool steps and validators.
- Plain text is laid out by my own canvas renderer on 816×1056 pages (Georgia 17 px), so every word box is known exactly. For PDFs, word boxes are estimated from text items by splitting widths in proportion to character count.
- All coordinates are in page units, and pages are rendered at 2× scale.
- Persistence: in memory only, with notes exportable as `notes.json`. A reload resets everything.
- Layout: a toolbar on top, the page column in the centre, a 26 px overview bar, and a 360 px sidebar (inspector, purposes with their AI annotation lists, notes).
- Styling: warm grey background. User ink is red. AI annotations are purple and dashed while pending, solid blue when accepted, and grey and faint when rejected. Highlighter is translucent yellow.
- The sample document is an original short essay that includes a few deliberately unsupported claims, so there is something to annotate.

## 6. Did the design remind me of a published system?

Yes. Taken together, the structure reminded me of research on **LLM-assisted pen/ink annotation of
documents**: a reader's freeform annotations are grouped and interpreted, a model infers the
*purpose* of an annotation, and the system then propagates annotations with that purpose to other
passages, which the reader accepts or rejects. My best recollection is a CHI-area paper/system
called something like **"AnnotateGPT"**, but I am not certain of the name, authors or venue. I did not
look it up, per the experiment rules.

Choices that came from that recollection rather than from the design:

- Reading the opaque identifiers as a document reader with **digital ink**. r5 "spatial" made by a human `generate` could just as well have been drawn regions or layout boxes.
- r13/r14 as **annotation purposes** (why the reader marked something), and r7 as a running list of purposes reused across marks.
- r15/r16/r17 as AI-generated annotations that **mirror the user's mark style** across the document, and process 4 as **accept/reject** of those annotations.
- Process 5 as attaching **comments/notes** to annotations, and process 6 as an **overview / scrollbar-style navigator** of annotations.
- Classifying marks into types such as underline, circle, highlight and margin before extraction (r9).

Choices that were my own and not from that memory: the specific geometric classifier and
thresholds, the context-sentence extraction, fuzzy quote anchoring, the prompts, the sample
essay, the text layout engine, the visual style, the stack, and all UI details listed above.
