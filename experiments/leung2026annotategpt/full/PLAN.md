# Plan — System X (pen-annotation essay reviewer)

Design: `design.json` (6 processes, no references, no images).
Repository was empty → proposed stack (taken as default, not waiting for confirmation):

- **Frontend**: React 18 + TypeScript + Vite. PDF rendering/text extraction with `pdfjs-dist`.
- **Backend**: Node + Express (TypeScript via `tsx`). Holds the model calls and the persistent annotation history.
- **Models**: every model step goes through one function `callModel()` in `server/llm.ts`, which runs
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the env. Swapping provider = rewriting that one function.
- **Persistence**: annotation history (purposes confirmed by the reviewer) in `data/annotation_history.json`. Document session state (strokes, AI annotations, ratings, replies) lives in browser memory.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| document | `File` (PDF) | the essay PDF picked by the user or the bundled sample | `src/App.tsx` |
| page_images | `PageImage[]` | data-URL + pixel size per rendered page | `src/types.ts`, `src/tools/preparePdf.ts` |
| document_text | `string` | essay text, words joined with spaces (paragraph/line breaks kept) | `src/tools/preparePdf.ts` |
| word_positions | `WordPosition[]` | `{index, page, text, x, y, w, h, charStart, charEnd}` normalized 0..1 page coords | `src/types.ts` |
| pen_strokes | `PenStroke[]` | `{id, page, points[{x,y,t,p}]}` normalized coords + timestamps | `src/types.ts` |
| annotation_clusters | `AnnotationCluster[]` | `{id, page, strokeIds, bbox, purpose?}` | `src/tools/clusterStrokes.ts` |
| annotation_history | `HistoryEntry[]` (server) | `{id, strokeTypes, annotatedText, purpose, createdAt}` | `server/annotationHistory.ts` |
| selected_annotation | `string \| null` | id of the tapped cluster | `src/App.tsx` |
| stroke_types | `StrokeType[]` | one of underline / strikethrough / circle / bracket / margin_mark / arrow / scribble / dot per stroke | `src/tools/classifyStrokes.ts` |
| annotation_images | `{closeUp, context}` PNG data URLs | close-up crop and wider in-context crop of page + ink | `src/tools/extractAnnotation.ts` |
| annotated_text | `{marked, context}` strings | words under the ink and their surrounding sentence(s) | `src/tools/extractAnnotation.ts` |
| history_matches | `HistoryEntry[]` (≤3) | most similar past annotations | `server/annotationHistory.ts` |
| purpose_options | `string[4]` | validated: exactly 4 distinct non-empty purposes | `server/model1InferPurpose.ts` |
| confirmed_purpose | `string` | chosen option or reviewer-typed purpose | `src/components/PurposePanel.tsx` |
| suggested_annotations | `SuggestedAnnotation[]` | `{sentence, target_words?, feedback}` from model_2 | `server/model2GenerateFeedback.ts` |
| located_annotations | `LocatedAnnotation[]` | suggestion + word indices on page, match quality, rating, replies | `src/tools/locateAnnotations.ts` |
| highlights | `Highlight[]` | per-line rects + colour derived from rating | `src/tools/highlights.ts` |
| feedback_target / reply_target | `string \| null` | id of tapped highlight | `src/App.tsx` |
| feedback_text / feedback_for_reply | `string` | the comment of that annotation | `src/components/FeedbackPopover.tsx` |
| rating | `'accept' \| 'helpful' \| 'reject'` | review verdict | `src/types.ts` |
| reviewed_annotations | `LocatedAnnotation[]` | after rating (rejected removed) | `src/tools/highlights.ts` |
| reply / feedback_thread | `string` / `{feedback, replies[]}` | reviewer follow-up attached to the annotation | `src/components/FeedbackPopover.tsx` |
| scrollbar | `ScrollMarker[]` | markers for manual annotations, assistant (pending) highlights, rated highlights | `src/tools/scrollbar.ts`, `src/components/AnnotationScrollbar.tsx` |
| navigation_target / focused_page | marker → scroll position | clicked marker, document scrolled + flashed | `src/components/AnnotationScrollbar.tsx` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | tool translate | `preparePdf()` `src/tools/preparePdf.ts` |
| 1 | human generate | pen drawing on page overlay `src/components/PageView.tsx` |
| 1 | tool compose | `clusterStrokes()` `src/tools/clusterStrokes.ts` (spatial + temporal proximity) |
| 2 | human select | tap a cluster in Select mode (`PageView`) |
| 2 | tool assign | `classifyStrokes()` `src/tools/classifyStrokes.ts` |
| 2 | tool extract | `extractAnnotation()` `src/tools/extractAnnotation.ts` |
| 2 | tool match | `matchHistory()` `server/annotationHistory.ts` (`POST /api/history/match`) |
| 2 | model_1 generate~ | `inferPurpose()` `server/model1InferPurpose.ts` (`POST /api/purpose`) |
| 2 | human specify | `PurposePanel` (4 option buttons + free text) |
| 2 | tool modify | `addHistory()` `server/annotationHistory.ts` (`POST /api/history`) |
| 3 | model_2 generate~ | `generateFeedback()` `server/model2GenerateFeedback.ts` (`POST /api/feedback`), triggered automatically after confirmation |
| 3 | tool match | `locateAnnotations()` `src/tools/locateAnnotations.ts` (exact then fuzzy) |
| 3 | tool translate | `toHighlights()` `src/tools/highlights.ts` (yellow overlays) |
| 4 | human select | tap a highlight (`PageView`) |
| 4 | tool extract | `FeedbackPopover` reads the annotation's feedback |
| 4 | human evaluate | Accept / Helpful / Reject buttons |
| 4 | tool modify | `applyRating()` `src/tools/highlights.ts` (green / blue / removed) |
| 5 | human select / tool extract / human specify / tool compose | reply box in `FeedbackPopover`, `addReply()` in `src/tools/highlights.ts` |
| 6 | tool translate | `buildScrollMarkers()` `src/tools/scrollbar.ts` |
| 6 | human select + tool translate | `AnnotationScrollbar` click → scroll document to the marker and flash it |

## Open choices (defaults taken)

- Provider: local Claude Code CLI; model_1 = `sonnet` (needs vision), model_2 = `sonnet`; overridable by `MODEL_1`, `MODEL_2` env.
- Images to model_1: written as temporary PNGs, model gets only the `Read` tool restricted to that temp dir.
- Layout: single page; toolbar on top, scrolling document in the centre, annotation scrollbar on its right edge, side panel on the right for purpose inference + status.
- Modes: Pen / Select toggle; a stylus (`pointerType === 'pen'`) always draws, so on tablets fingers select and the pen writes without switching.
- A sample essay PDF is generated (`npm run sample`) and loadable with one click.
