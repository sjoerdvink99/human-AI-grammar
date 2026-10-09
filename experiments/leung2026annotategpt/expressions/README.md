# Ink Purpose Reader

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json` ("System X"). You annotate a document with a pen. The app works out what kind of mark each annotation is and which text it covers, and a model suggests what the annotation was *for*. Once you confirm a purpose, a second model annotates the rest of the document for that purpose. You can rate the AI annotations, reply to them, and jump between them using an annotated scrollbar.

## Run

```bash
npm install
npm run dev        # API on :3001 + Vite on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Requirements: Node 20+ and the Claude Code CLI (`claude`) installed and logged in. All model calls go through
`callModel()` in `server/llm.ts`. It spawns `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
Environment variables: `CLAUDE_BIN`, `CLAUDE_MODEL`, `PURPOSE_MODEL` (model_1), `ANNOTATE_MODEL` (model_2), `PORT`.

```bash
npm test           # unit tests for the deterministic tool steps
npm run typecheck
```

## How to use

1. Open a PDF or text file, paste text, or use the sample essay.
2. In **Pen** mode, draw on the page: underline, strike through, circle, bracket in the margin, or scribble.
3. Click the **?** badge in the margin next to your ink (or tap the ink) to open it in the side panel.
4. Pick or edit one of the suggested purposes, then click **Confirm & annotate document**.
5. Click a highlight to read the AI's reason, rate it 👍/👎, or reply. 👎 hides the highlight.
6. Click marks on the scrollbar to the right of the pages to jump to them. Red marks are your ink; coloured marks are AI annotations.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[tool translate]` document → page_images + document_text + word_positions | `translatePdf`, `translateText` — `src/doc/translate.ts` |
| 1 | `[human generate]` pen_strokes | pointer handlers in `src/components/PageView.tsx` |
| 1 | `[tool compose]` → annotation_clusters | `addStrokeToClusters` — `src/ink/compose.ts` |
| 2 | `[human select]` → selected_annotation | cluster badge / tap → `selectCluster` in `src/App.tsx` |
| 2 | `[tool assign]` → stroke_types | `assignStrokeTypes` — `src/ink/assign.ts` |
| 2 | `[tool extract]` → annotation_images + annotated_text | `extractAnnotation` — `src/ink/extract.ts` |
| 2 | `[tool match]` → history_matches | `matchHistory` — `src/ink/matchHistory.ts` |
| 2 | `[model_1 generate]~` → purpose_options | `POST /api/purposes` (`server/index.ts`), prompt `purposePrompt` (`server/prompts.ts`) |
| 2 | `[human specify]` → confirmed_purpose | `src/components/AnnotationPanel.tsx` → `confirmPurpose` in `src/App.tsx` |
| 2 | `[tool modify]` annotation_history_1 → _2 | `POST /api/history` → `appendHistory` (`server/history.ts`) |
| 3 | `[model_2 generate]~` → suggested_annotations | `POST /api/annotate`, prompt `annotatePrompt`; triggered by `runAnnotate` in `src/App.tsx` |
| 3 | `[tool match]` → located_annotations | `locateSuggestions` — `src/doc/locate.ts` |
| 3 | `[tool translate]` → highlights | highlight `<rect>`s in `src/components/PageView.tsx` |
| 4 | `[human select]` → feedback_target | tap a highlight / list item → `selectAnnotation` in `src/App.tsx` |
| 4 | `[tool extract]` → feedback_text | `src/components/AiAnnotationPanel.tsx` (explanation shown) |
| 4 | `[human evaluate]` → rating | 👍/👎 buttons, `AiAnnotationPanel.tsx` |
| 4 | `[tool modify]` → reviewed_annotations + highlights_2 | `rateAnnotation` in `src/App.tsx`; rendering by rating in `PageView.tsx` |
| 5 | `[human select]`, `[tool extract]` → reply_target, feedback_for_reply | same panel, thread starts with the AI explanation |
| 5 | `[human specify]` → reply | reply box, `AiAnnotationPanel.tsx` |
| 5 | `[tool compose]` → feedback_thread | `addReply` in `src/App.tsx` (`LocatedAnnotation.thread`) |
| 6 | `[tool translate]` → scrollbar | `src/components/AnnotatedScrollbar.tsx` |
| 6 | `[human select]` → navigation_target | scrollbar mark / track click |
| 6 | `[tool translate]` → focused_page | `navigate` in `src/App.tsx` (scroll and flash the page) |

The type names in `src/types.ts` follow the design's identifiers. `PLAN.md` holds the plan, and `NOTES.md` lists the decisions the design left open.
