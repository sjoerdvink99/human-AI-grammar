# Plan — "System X" (pen annotations → inferred purpose → AI annotations)

The design has no goal, description, representation descriptions, references or images, so the
meaning below is inferred from the identifiers. Reading of the design as a whole:

A reader opens a document and annotates it with a pen (underline, circle, brackets, margin marks).
Strokes are grouped into annotation clusters. When the reader selects a cluster, the system classifies
the strokes, extracts the annotated text and an image of the annotation, matches it against the
reader's annotation history, and a model proposes what the annotation is *for* (purpose options).
The reader confirms or rewrites a purpose, which is stored in the history. A second model then
annotates the rest of the document with that purpose; suggestions are located on the page and drawn
as highlights. The reader can rate each AI annotation (thumbs up/down), reply to it in a thread, and
navigate via an annotated scrollbar showing where ink and AI highlights are.

## Stack (repository was empty)

- Vite + React + TypeScript frontend (`src/`), Express + TypeScript backend run with `tsx` (`server/`).
- `pdfjs-dist` in the browser to translate PDFs into page images, text and word positions; plain
  text / the built-in sample is laid out onto canvas pages by our own code.
- All model calls go through one function `callModel()` in `server/llm.ts`, which spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- `zod` validates model output.
- Annotation history persisted in `data/history.json` on the server; everything else in memory.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| document | `File \| string` | uploaded PDF, pasted text, or sample text | `src/App.tsx` |
| page_images | `PageImage[]` | data URL + width/height per page | `src/types.ts`, `src/doc/translate.ts` |
| document_text | `string` | all words joined, with word indices | `src/doc/translate.ts` |
| word_positions | `Word[]` | `{i, text, page, x, y, w, h, line}` | `src/doc/translate.ts` |
| pen_strokes | `Stroke[]` | `{id, page, points[], t0, t1}` | `src/ink/compose.ts` |
| annotation_clusters | `Cluster[]` | `{id, page, strokeIds, bbox}` | `src/ink/compose.ts` |
| selected_annotation | `string \| null` | selected cluster id | `src/App.tsx` |
| stroke_types | `StrokeType[]` | one of underline, strikethrough, circle, bracket, margin_note, mark per stroke | `src/ink/assign.ts` |
| annotation_images | `string[]` | PNG crop of page + ink for the cluster | `src/ink/extract.ts` |
| annotated_text | `string` | words covered by the ink | `src/ink/extract.ts` |
| annotation_history | `HistoryEntry[]` | `{id, text, strokeTypes, purpose, createdAt}` | `server/history.ts` |
| history_matches | `HistoryEntry[]` | up to 3 similar past entries | `src/ink/matchHistory.ts` |
| purpose_options | `string[]` | 3 model-proposed purposes | `server/index.ts` |
| confirmed_purpose | `Purpose` | `{id, text, color, sourceClusterId}` | `src/App.tsx` |
| suggested_annotations | `{quote, explanation}[]` | model output | `server/index.ts` |
| located_annotations | `LocatedAnnotation[]` | suggestion + word range + rects + rating + thread | `src/doc/locate.ts` |
| highlights | SVG rects | drawn from located_annotations | `src/components/PageView.tsx` |
| feedback_target / reply_target | `string \| null` | selected AI annotation id | `src/App.tsx` |
| feedback_text / feedback_for_reply | `string` | explanation of the selected AI annotation | `src/components/AiAnnotationPanel.tsx` |
| rating | `'up' \| 'down'` | reader's verdict | `src/components/AiAnnotationPanel.tsx` |
| reviewed_annotations | `LocatedAnnotation[]` | with rating applied; down-rated ones are faded/hidden | `src/App.tsx` |
| reply / feedback_thread | `string`, `Thread` | `{annotationId, feedback, replies[]}` | `src/App.tsx` |
| scrollbar | component | minimap of ink + highlight marks | `src/components/AnnotatedScrollbar.tsx` |
| navigation_target / focused_page | mark → scroll + flash | | `src/components/AnnotatedScrollbar.tsx` |

## Transformations

| # | actor op | implementation |
| --- | --- | --- |
| P1 | tool translate | `translatePdf` / `translateText` in `src/doc/translate.ts` |
| P1 | human generate | pen drawing on SVG overlay, `PageView.tsx` |
| P1 | tool compose | `addStrokeToClusters` in `src/ink/compose.ts` (time + distance grouping) |
| P2 | human select | click the cluster's "?" badge or the cluster in Select mode |
| P2 | tool assign | `assignStrokeTypes` in `src/ink/assign.ts` (geometric heuristics) |
| P2 | tool extract | `extractAnnotation` in `src/ink/extract.ts` |
| P2 | tool match | `matchHistory` in `src/ink/matchHistory.ts` |
| P2 | model_1 generate~ | `POST /api/purposes` → `callModel` with purpose prompt |
| P2 | human specify | purpose option cards + editable text, `AnnotationPanel.tsx` |
| P2 | tool modify | `POST /api/history` appends entry (history_1 → history_2) |
| P3 | model_2 generate~ | `POST /api/annotate` → `callModel` with annotate prompt (triggered by confirming a purpose) |
| P3 | tool match | `locateSuggestions` in `src/doc/locate.ts` |
| P3 | tool translate | highlight rects in `PageView.tsx` |
| P4 | human select / tool extract / human evaluate / tool modify | click highlight → `AiAnnotationPanel` shows explanation, 👍/👎, `rateAnnotation` in `App.tsx` |
| P5 | human select / tool extract / human specify / tool compose | same panel, reply box, `addReply` in `App.tsx` |
| P6 | tool translate / human select / tool translate | `AnnotatedScrollbar.tsx` marks → scroll to page and flash |

## Open choices (defaults taken)

- Provider: local Claude Code CLI behind `callModel` (required by the brief).
- Persistence: history in a JSON file; document session in memory.
- Layout: toolbar on top, document pages centre, annotated scrollbar right of pages, side panel right.
- Selecting vs. drawing: Pen / Select mode toggle, plus a "?" badge on each cluster usable in either mode.
- No steps added beyond the design.
