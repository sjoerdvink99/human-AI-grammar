# Implementation notes

`design.json` contains only six process expressions. It has no name, goal, description, representation
descriptions, references or images. Everything below was decided by me, not by the design.

## Interpretation

- **What the system is.** I read it as a document reader in which pen annotations reveal a reading purpose. A model
  infers that purpose (model_1), and a second model annotates the rest of the document for it (model_2). The
  identifiers that point this way are `pen_strokes`, `annotation_clusters`, `stroke_types`, `purpose_options`,
  `confirmed_purpose`, `suggested_annotations`, `highlights` and `scrollbar`.
- **`document_1: artifact language`.** Accepted as a PDF, a .txt/.md file, pasted text, or a built-in sample essay that I
  wrote myself. The design gives the medium as language, but people normally annotate PDFs, so I support both.
- **Triggers.** Process 1 runs on upload. Clustering runs after every stroke. Process 2 starts when the reader selects a
  cluster. Process 3 starts automatically when a purpose is confirmed (the design only links them through
  `confirmed_purpose_1`). Processes 4 and 5 start from clicking a highlight. Process 6 is always visible.
- **Loop P3 → P2.** The design says "process 2 continues from process 3 through page_images". I implemented this as
  repeated rounds: the reader can ink again, confirm another purpose, and get another colour-coded set of AI annotations.
  Earlier rounds are kept. Confirming a purpose with identical text replaces that purpose's annotations.
- **Model inputs are subsets of the preceding state.**
  - model_1 receives the annotation image, the annotated text, the stroke types and the history matches. It does not
    receive the full annotation history, only the matches.
  - model_2 receives the document text and the confirmed purpose. Page images and word positions are not sent;
    word positions are used afterwards by `tool match`.
- **Processes 4 and 5 share one side panel.** The same click selects both `feedback_target` and `reply_target`.
  `feedback_text` and `feedback_for_reply` are both the AI's explanation, shown as the first message of the thread.
- **What a rating does (`tool modify` → `highlights_2`).** 👍 makes the highlight more opaque. 👎 hides it from the page;
  a toolbar toggle shows hidden ones as dashed outlines. Clicking the same rating again removes it.
- **Replies are stored, not answered.** The design has no model step after a reply, so the AI does not respond.
- **`focused_page`.** The app scrolls to the target position and briefly outlines the page in blue.

## Data formats

- All coordinates are in page-image pixel space. Pages are rendered 900 px wide.
- `Word {i, text, page, x, y, w, h, line}`. In PDFs, word boxes are estimated by splitting each pdf.js text item in
  proportion to character count. Adjacent fragments (ligatures) are glued back together.
- `Stroke {id, page, points[{x,y,t}], t0, t1}`. `Cluster {id, page, strokeIds, bbox, lastT}`.
- Stroke types: `underline | strikethrough | circle | bracket | margin_note | mark`.
- `HistoryEntry {id, text, strokeTypes, purpose, createdAt}`, persisted in `data/history.json`.
- model_1 returns `{"purposes": [3 strings]}`. model_2 returns `{"annotations": [{quote, explanation}]}` (at most 10 are
  requested and at most 30 accepted). Both are validated with zod, with one retry on invalid JSON.
- `LocatedAnnotation` holds the quote, explanation, word range, a rectangle per line, an optional rating, and a thread
  (`feedback_thread`).

## Algorithms (deterministic tool steps)

- **compose.** A stroke joins a cluster on the same page if it starts within 2.5 s of that cluster's last stroke and
  lies within 60 px of its bounding box.
- **assign.** Geometric heuristics:
  - circle: the stroke ends near its start and its path length is more than 1.7× the larger side of its box
  - flat horizontal stroke: strikethrough if it crosses the middle band of a word, otherwise underline
  - bracket: a tall, thin stroke
  - margin_note: a stroke outside the text column
  - mark: anything else
- **extract.** Which words count as annotated depends on the type:
  - underline: the line directly above the stroke
  - strikethrough: the words it crosses
  - circle: words whose centre is inside the loop
  - bracket: every line in its vertical span
  - margin note: the nearest line
  - The annotation image is a crop of the page with the ink drawn in red, padded by 40 px.
- **match (history).** Score = 0.5 × stroke-type overlap + Jaccard similarity of content words. Keeps the top 3
  entries scoring above 0.2.
- **match (locate).** Looks for an exact normalised word sequence first, then the best same-length window with at least
  70% bag-of-words overlap. Suggestions that overlap an earlier one or cannot be found are dropped, and the panel shows
  how many were dropped.

## Model prompts

Both prompts are in `server/prompts.ts`. Each model has its own system prompt.

- **model_1** infers 3 imperative purposes of 15 words or fewer, general enough to apply elsewhere in the document,
  and prefers a purpose from history when one fits. When an image is attached, the CLI is given only the `Read` tool,
  limited to the temporary directory holding the PNG. The PNG is deleted after the call.
- **model_2** returns up to 10 verbatim quotes of 3–40 words that do not overlap, each with a 1–2 sentence explanation
  addressed to the reader. The document is cut off at 120k characters.
- Provider: `callModel()` in `server/llm.ts` runs `claude -p --output-format json --system-prompt … --tools ""`, with
  `CLAUDECODE` removed from the environment and a 240 s timeout.

## Layout, styling, interaction

- Toolbar on top. Pages scroll in the centre. A 22 px annotated scrollbar sits to the right of the pages, replacing the
  native one, and a 360 px side panel is on the far right.
- **Pen / Select modes.** In Pen mode, a tap shorter than 5 px selects what is under it instead of drawing. Each
  cluster has a **?** badge in the right margin that works in either mode. The badge turns into a ✓ filled with the
  purpose colour once a purpose is confirmed.
- **Purpose options** are radio cards plus an editable "write your own" field that is pre-filled from the selected
  option when focused. There is also "Other suggestions" (regenerate), and the confirm button is labelled
  **Confirm & annotate document**.
- Each purpose gets a colour from a fixed palette of 6. Highlights are drawn with multiply blending.
- **Scrollbar** marks: red ticks on the left for ink, purpose-coloured ticks on the right for AI annotations, and a
  blue box for the current viewport. Clicking the track jumps to that position.
- Ink is red at 2.6 px. Pages use Georgia for text; the UI uses the system font.
- Also added: undo last stroke, erase a cluster, close document.
- Loading states have spinners. Errors show **Try again** / **Retry**. **Regenerate** re-runs model_2.

## Libraries

React 19 + Vite + TypeScript, Express 5, pdfjs-dist, zod, tsx, concurrently. Tests use `node:test`. Playwright was
used outside the repository for a browser walkthrough.

## Persistence

Only the annotation history persists, in a JSON file on the server. The document, ink, AI annotations, ratings and
threads live in memory and are lost on reload.

## Verification

- `npm run typecheck` passes, `npm test` passes 6/6, and `npm run build` succeeds.
- In a headless Chromium walkthrough with the real CLI, every step of the 6 processes was reached: sample essay → underline →
  stroke typed as Underline → 3 purposes → confirm → 9–10 highlights → 👍 → reply → scrollbar jump to page 2.
- PDF upload was checked with a generated PDF: a circle was recognised and its words were extracted.
- Screenshots are in `docs/`.

## Known limitations

- Stroke typing is heuristic and only checked against synthetic strokes.
- Word boxes in PDFs are approximate.
- Scanned PDFs have no text layer, so there is nothing to annotate.
- Each model call takes several seconds; responses are not streamed.

## Did the design remind me of a published system?

Yes. Pen annotations on a document, an LLM inferring the *purpose* of an annotation, a history of past annotations,
the AI annotating the rest of the document for that purpose, feedback threads and an annotated scrollbar together
reminded me of recent HCI work on LLM-assisted pen annotation by Shimabukuro, Collins and colleagues. I believe it is
called something like "AnnotateGPT". My memory of its details is vague and I did not look it up.

Choices influenced by that memory rather than by the design:
- Reading the whole design as "infer the reader's purpose from their ink, then annotate the rest of the document the same
  way". The identifiers suggest this, but the memory made me confident enough to build around it without a description.
- Phrasing purposes as short, reusable reading goals.
- Leaving AI annotations as coloured highlights with an explanation, instead of having the AI draw synthetic ink.

Everything else came from the identifiers or my own defaults, not from that paper: the stroke categories, the clustering
thresholds, the history scoring, the scrollbar look, the 👍/👎 behaviour, the threads with no AI reply, and the layout.
