# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Only the six expressions and their connections are given. I therefore infer one coherent reading
of the identifiers (confirmed here as my default, per the experiment instructions) and build that.

## Interpretation

An **AI-assisted pen-annotation reader**. A document (r1) is turned into pages, full text and word
records. The reader draws ink on the pages; strokes are grouped into annotations. Selecting an
annotation lets the system classify the marks, extract the marked text and its context, and ask a
model to suggest *why* the reader made the mark. The reader confirms/edits a purpose, which a
second model uses to find other passages in the document that deserve the same annotation. Those
AI annotations are drawn on the pages; the reader can accept/reject them, attach notes to them,
and navigate everything through an overview bar.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact language | the source document (PDF file, or pasted/sample plain text) | `src/state.ts` (`SourceDoc`) |
| r2* | artifact visual | rendered page images (one canvas/bitmap per page) | `src/types.ts` `PageImage` |
| r3 | artifact language | full plain text of the document, with page markers | `src/types.ts` `DocModel.fullText` |
| r4* | artifact record | word records `{i, text, page, x, y, w, h, line}` | `src/types.ts` `WordRecord` |
| r5* | artifact spatial | raw ink strokes (points, tool, time) | `src/types.ts` `Stroke` |
| r6* | artifact spatial | stroke groups = user annotations (strokes + bbox) | `src/types.ts` `InkGroup` |
| r7* | artifact language | list of confirmed annotation purposes | `src/types.ts` `Purpose` |
| r8 | selection spatial | the selected ink group | `App` state `selectedGroupId` |
| r9* | label categorical | per-stroke mark type: underline, strikethrough, circle, highlight, margin, freeform | `src/types.ts` `MarkLabel` |
| r10* | artifact visual | cropped image(s) of the marked region | `Analysis.crops` |
| r11 | artifact language | the marked text | `Analysis.markedText` |
| r12* | artifact language | context sentences around the mark | `Analysis.context` |
| r13* | artifact language | model-suggested purposes (3 candidates) | `Analysis.suggestions` |
| r14 | instruction language | the purpose the human confirms / writes | `Purpose.text` |
| r15* | artifact record | model-found passages `{quote, page, reason}` | `server` response `FoundPassage` |
| r16* | artifact record | AI annotations anchored to words `{quote, reason, wordIdx, rects, type, status}` | `src/types.ts` `AIAnnotation` |
| r17* | artifact visual | AI annotation overlays drawn on pages (SVG) | `src/components/PageView.tsx` |
| r18 / r22 | selection spatial | a clicked AI annotation | `App` state `selectedAIId` |
| r19 / r23 | artifact language | the selected AI annotation's text (+ reason) | `src/components/AIInspector.tsx` |
| r20 | evaluation categorical | accept / reject | `AIAnnotation.status` |
| r21* | artifact record | AI annotations after evaluation | same list, new version |
| r24 | artifact language | the human's note | `AIInspector` textarea |
| r25 | artifact record | a note record `{quote, note, page, purpose, created}` | `src/types.ts` `NoteRecord` |
| r26 | artifact visual | overview bar of the whole document with all marks | `src/components/Overview.tsx` |
| r27 | selection spatial | clicked position/mark in the overview | `Overview` click |
| r28 | artifact visual | the main view scrolled/zoomed to that place, flashed | `src/components/DocView.tsx` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | tool translate r1→r2,r3,r4 | `loadPdf` (pdf.js) / `layoutText` (own canvas layout) | `src/lib/translate.ts` |
| 1 | human generate r5 | pointer drawing with Pen / Highlighter | `src/components/PageView.tsx` |
| 1 | tool compose r5→r6 | `composeGroups` (time + proximity grouping, 900 ms idle) | `src/lib/ink.ts` |
| 2 | human select r8 | click an ink group in Select mode | `PageView` |
| 2 | tool assign r9 | `assignLabels` geometric classifier | `src/lib/ink.ts` |
| 2 | tool extract r10,r11 | `extractMarked` (crop + covered words) | `src/lib/ink.ts` |
| 2 | tool match r12 | `matchContext` (containing sentences) | `src/lib/ink.ts` |
| 2 | model_1 generate~ r13 | `POST /api/suggest-purposes` → `suggestPurposes` | `server/prompts.ts` |
| 2 | human specify r14 | pick/edit a suggestion or write own | `src/components/GroupInspector.tsx` |
| 2 | tool modify r7→r7_2 | append purpose to list | `App.confirmPurpose` |
| 3 | model_2 generate~ r15 | `POST /api/find-passages` → `findPassages` (auto-triggered by r14) | `server/prompts.ts` |
| 3 | tool match r16 | `anchorPassages` fuzzy word-sequence matching | `src/lib/anchor.ts` |
| 3 | tool translate r17 | SVG overlay rendering | `PageView` |
| 4 | human select r18 / extract r19 / evaluate r20 / modify r21,r17_2 | AI inspector with Accept / Reject | `AIInspector`, `App.evaluate` |
| 5 | human select r22 / extract r23 / specify r24 / compose r25 | AI inspector note box → notes list | `AIInspector`, `App.addNote` |
| 6 | tool translate r26 / human select r27 / tool translate r28 | overview bar, click → scroll + flash | `Overview`, `DocView.scrollTo` |

All model calls go through one function `callModel()` in `server/model.ts` (Claude Code CLI,
`claude -p --output-format json`, `CLAUDECODE` removed from env).

## Open choices and defaults taken

- Stack: Vite + React + TypeScript frontend, Express (tsx) backend, pdfjs-dist. One `npm run dev`.
- Provider: local Claude Code CLI behind `callModel`.
- Persistence: in memory only; notes exportable as JSON.
- Layout: toolbar on top; pages in a scrolling column; overview bar to its right; inspector sidebar on the right.
- Model_1 sees crop image(s) via a temp PNG file and the Read tool (falls back to text-only if that fails).
- Model_2 gets full text (r3) with page markers; r4 and r2 are used deterministically by the match/translate tools rather than sent in the prompt (size).
