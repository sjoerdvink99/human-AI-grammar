# Implementation notes

Decisions the design (`design.json`: six processes, representation descriptions, no references, no images)
did not determine, and what I chose.

## Stack and infrastructure

- **Stack**: React 19 + TypeScript + Vite frontend; Node + Express backend run with `tsx`. Vitest for unit tests, Playwright script for an end-to-end walk.
- **PDF handling**: `pdfjs-dist` in the browser renders pages (scale 2, PNG data URLs) and supplies text items.
- **Model provider**: local Claude Code CLI through one function, `callModel()` in `server/llm.ts`: `claude -p --output-format json --json-schema <schema> --system-prompt … --no-session-persistence --model <m>`, prompt piped through stdin, `CLAUDECODE` removed from the environment, 180 s timeout. Reads `structured_output` and falls back to parsing JSON from `result`.
- **Model choice**: `sonnet` for both model_1 and model_2, overridable with `MODEL_1` / `MODEL_2`.
- **Images to model_1**: the CLI in `-p` mode has no inline image input, so the two annotation images go into a fresh temp directory and the model gets only the `Read` tool, limited to that directory with `--add-dir`. The directory is deleted after the call. model_2 runs with no tools at all (`--tools ""`).
- **Persistence**: `annotation_history` is a JSON file at `data/annotation_history.json` on the server, so it carries across documents and sessions ("saved for future inferences"). Everything else (strokes, clusters, AI annotations, ratings, replies) lives in browser memory for the open document and is not saved.
- **Sample content**: `scripts/make-sample.mjs` (pdf-lib) generates a two-page argumentative essay with recurring errors ("alot", comma splices, unsupported claims) so that propagation has something to find.

## Data formats

- All positions are **normalized page coordinates** (0..1, origin top-left), so they don't depend on display size.
- `word_positions`: `{index, page, text, x, y, w, h, charStart, charEnd}`. pdf.js gives positions per text item, not per word, so each word's x and width are estimated from the item's width split in proportion to `measureText` widths in a generic serif font. Character offsets link every word to `document_text`.
- `document_text`: words joined with spaces; a blank line where the vertical gap is larger than about 2.4 line heights (paragraph break).
- `pen_strokes`: `{id, page, points:[{x,y,t,p}]}` with timestamps and pressure.
- `annotation_clusters`: `{id, page, strokeIds, bbox, purpose?}`.
- `stroke_types`: a fixed set: underline, strikethrough, circle, bracket, margin_mark, arrow, scribble, dot.
- `annotated_text`: `{marked, context, wordIndices}`: the words under the ink plus the full sentence(s) around them.
- `annotation_images`: close-up (ink bbox plus padding, ≤900 px wide) and context (full page width, ±12 % of page height around the ink, ≤1000 px). Both have the ink drawn over them in red.
- `annotation_history` entry: `{id, strokeTypes, annotatedText, purpose, createdAt}`.
- `suggested_annotations`: `{sentence, target_words?, feedback}` (JSON schema enforced, at most 8).
- `located_annotations`: the suggestion plus `sentenceWordIndices`, `highlightWordIndices`, `page`, `match: exact|fuzzy`, `matchScore`, `purpose`, `sourceClusterId`, `rating?`, `replies[]`. The `feedback_thread` is this annotation's `feedback` together with its `replies`.

## Tool heuristics

- **Clustering** (process 1): a new stroke joins every open cluster on the same page whose bbox is within 0.025 page units of it. It also joins any cluster whose last stroke ended no more than 1.5 s before this one started, if the cluster is within 0.12. Joined clusters merge. Clusters with a confirmed purpose are closed: new ink beside them starts a new annotation. Clustering runs incrementally after each stroke.
- **Stroke classification** (tool assign): geometric rules covering dot length, loop closure for circles, flat-and-straight lines, tall-and-narrow lines for brackets, long straight diagonals for arrows, and "in the margin" (outside the page's text column). A flat line counts as strikethrough when its middle crosses the middle of the words beneath it, and as underline otherwise.
- **Annotated text** (tool extract): a word is marked when its centre falls inside the ink bbox. For flat marks the bbox reaches up one line, to catch the words an underline sits below. If no word qualifies, the lines beside the mark are used (margin marks), then the nearest line.
- **History match**: score = 0.6 × Jaccard of stroke types + 0.4 × Jaccard of content words, plus a slight recency bonus. Matches need a score above 0.15. The top 3 are kept.
- **Locating suggestions** (process 3 tool match): normalize tokens (lowercase, strip punctuation, unify quotes). Try an exact token-sequence match first. Otherwise a fuzzy match: sliding windows of length n±20 %, scored by token edit distance, accepted at ≥ 0.72. `target_words` are matched inside the located sentence to narrow the highlight; if they aren't found, the whole sentence is highlighted. Suggestions that overlap the reviewer's own annotated words are dropped, and so are duplicates of a sentence already located. Suggestions that can't be located are counted and reported ("N could not be located") rather than shown.
- **Highlights**: one rect per visual line of the highlighted words. Colours: yellow for pending, green for accept, blue for helpful. Reject removes the annotation entirely.

## Model prompts

- **model_1** (`server/model1InferPurpose.ts`): the system prompt casts the model as an assistant to a teacher marking essays with a pen. It asks for exactly four different, concrete, one-sentence feedback purposes specific to the marked text, most likely first, and treats stroke kinds and the teacher's past purposes as evidence. It also asks the model to read any handwriting in the images. The user prompt contains the stroke kinds, the marked text, the context sentence, the history matches, the two image paths, and, when regenerating, the earlier options to avoid. Output schema: `{options: string[4]}`. Validation requires four distinct non-empty strings; there is one retry, then an error is shown.
- **model_2** (`server/model2GenerateFeedback.ts`): the system prompt asks the model to scan the whole essay for *other* passages where the same feedback applies. It must copy each sentence exactly, optionally name target words, and write a 1–2 sentence student-facing comment in the teacher's voice. It is capped at 8 and an empty list is allowed. The user prompt contains the confirmed purpose, the essay text, and the passage already annotated (to skip). Output schema: `{annotations:[{sentence, target_words?, feedback}]}`, then validated and deduplicated.
- The design's state before model_2 also contains `word_positions` and `page_images`. I did **not** send those to the model: positions are used by the next tool step, and the page images would add cost without helping a text task. I did add one piece of information not in that state: the text the reviewer marked, so the model skips that passage. Strictly, this comes from process 2's `annotated_text`.

## Interaction and layout

- **Layout**: a toolbar on top (Open PDF, Load sample, Pen/Select toggle, document name, counts). The pages scroll in the centre at up to 860 px wide. The custom marker scrollbar replaces the native one at the right edge of the document, and a 360 px sidebar sits on the right.
- **Input modes**: in Pen mode the mouse and stylus draw. In Select mode they tap. A stylus (`pointerType === 'pen'`) always draws, while touch never draws (so fingers scroll and select). A quick pen tap (under 300 ms, almost no movement) on existing ink or a highlight selects it instead of leaving a dot, so a pen-only workflow works. Keyboard shortcuts: `P`, `S`, `Esc`.
- **Process 2 trigger**: tapping a cluster immediately runs assign → extract → match → model_1 ("when the reviewer taps"). The sidebar panel shows the close-up image, stroke-type chips, the marked text, and "Using N similar past annotations". While the model runs it shows a spinner and the status text "Inferring what this mark is for…". It then offers four option buttons, a free-text "Or write your own" field, and "↻ Suggest different purposes". Regenerating sends the earlier options as ones to avoid. Earlier rounds stay available under "Show earlier suggestions".
- **Process 3 trigger**: it starts automatically when a purpose is confirmed. An "Assistant activity" list in the sidebar shows each run (spinner, number highlighted, number not located, Retry on error). Several runs can go at once. Confirming a new purpose for the same cluster removes that cluster's *unrated* suggestions from the earlier run.
- **Re-tapping a confirmed cluster** shows its confirmed purpose and infers fresh options, so the reviewer can change it.
- **Processes 4/5**: tapping a highlight opens a popover anchored below it (above it near the page bottom). The popover holds a purpose tag, the comment, a note on approximate location when the match was fuzzy, Accept / Helpful / Reject, the reply thread, and a reply field. Ratings take effect immediately and can be changed later between accept and helpful.
- **Process 6**: the marker bar is a 16 px strip with a thumb showing the visible region. Markers sit at (page + y) / pageCount: red for the reviewer's annotations, yellow for pending AI suggestions ("assistant markers"), and green or blue for rated ones. Each has a tooltip. Clicking a marker smooth-scrolls the spot to the centre of the view and flashes the target. Clicking the empty track jumps there.
- **Ink style**: red pen, 2.4 px. Clusters show a dashed outline when selected, a faint outline and a ✓ badge once confirmed.
- **Not added** (not in the design): undo/erase of strokes, saving the reviewed document, exporting comments, authentication.

## Verification

- `npm run typecheck` passes, and `npm test` passes 15 unit tests covering clustering, classification, extraction, locating, rating, replies, markers, and output validation. `npm run build` succeeds (with a bundle-size warning from pdf.js).
- `scripts/e2e.mjs` (Playwright, real CLI model calls) walked through all six processes. It drew a circle around "alot" (classified as circle, marked "alot"), got four purposes from model_1, confirmed the spelling purpose, and saw history grow. model_2 then produced 2 highlights. The script read the feedback, replied, rated one helpful (it turned blue), and rejected the other (removed). It checked the markers (manual + helpful) and the marker navigation and flash. Every transformation was reachable. The "Suggest different purposes" path was not covered by the e2e script.

## Did the design remind me of a published system?

Somewhat, but not of one I can name with confidence. The combination of a digital pen on documents, an LLM inferring the *purpose* of a freehand annotation, and propagating that annotation's feedback to similar passages for verification reads like a recent HCI research prototype (CHI/UIST style) on LLM-assisted pen annotation. I don't remember a specific title, authors, or its interface well enough to have drawn on it. I didn't look anything up.

Choices that came from general background knowledge rather than from the design:
- "Stylus always draws, finger selects/scrolls" comes from the pen + touch interaction literature (e.g. Hinckley et al.) and tablet apps.
- The annotation marker scrollbar with coloured ticks comes from code editors and document viewers (search-result and diff ticks). The design only says "a specialized scrollbar".
- Classifying strokes into underline / circle / strikethrough / margin mark etc. extends the design's own examples ("underline, circle or margin note") with the usual proofreading-mark vocabulary.
- Using an essay with spelling and comma-splice errors as the sample follows ordinary writing-feedback practice.

Everything else (the four options, the free-text purpose, the saved history, the two image views, exact-then-fuzzy matching, yellow highlights, accept/helpful/reject with recolour/remove, replies) comes directly from the design's process descriptions.
