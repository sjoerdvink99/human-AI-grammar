# Ink Reader (implementation of "System X", `design.json`)

![Screenshot of the rebuilt app](screenshot.webp)

A pen-annotation document reader. You mark a document with ink; the system works out what you
marked, a model suggests why you marked it, and once you confirm that purpose a second model
annotates similar passages across the document for you to review, comment on, and navigate.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # API on :8787, web on :5173 (Vite picks the next free port if taken)
```

Production: `npm run build && npm start` (serves `dist/` and the API on :8787).
Checks: `npm run typecheck`, `npm test`.

Environment: `MODEL_NAME` (optional, passed to `claude --model`), `MODEL_IMAGES=off` (don't send
crop images to model_1), `PORT`.

## Using it

1. A sample essay loads on start. You can also open a PDF / .txt / .md file or paste text.
2. Draw with **Pen** (P) or **Highlighter** (H): underline, strike through, circle, bracket in the margin.
3. Switch to **Select** (V) and click your mark. The sidebar shows the mark type, a crop, the marked
   text, its context, and three suggested purposes.
4. Pick or edit a purpose and click **Apply purpose & find similar passages**. AI annotations
   appear in purple and dashed (pending), drawn in the style of your mark.
5. Click an AI annotation to **Accept** or **Reject** it or **add a note**. Notes can be exported as JSON.
6. Use the narrow overview bar beside the pages to jump to any mark.

## Design → code map

All model calls go through `callModel()` in `server/model.ts` (Claude Code CLI:
`claude -p --output-format json`, with `CLAUDECODE` removed from the environment).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool translate]` r1 → r2\* + r3 + r4\* | `translateDoc`, `loadPdf`, `layoutText`, `buildFullText` in `src/lib/translate.ts` |
| 1 | `[human generate]` → r5\* | pointer drawing in `src/components/PageView.tsx` (`onDown/onMove/onUp`) |
| 1 | `[tool compose]` r5\* → r6\* | `composeGroups` in `src/lib/ink.ts`, run 900 ms after the pen goes idle (`App.tsx`) |
| 2 | `[human select]` → r8 | click a group in Select mode (`PageView` → `App.selectGroup`) |
| 2 | `[tool assign]` → r9\* | `assignLabel` in `src/lib/ink.ts` |
| 2 | `[tool extract]` → r10\* + r11 | `extractCrop`, `extractMarkedText` in `src/lib/ink.ts` |
| 2 | `[tool match]` → r12\* | `matchContext` in `src/lib/ink.ts` |
| 2 | `[model_1 generate]~` → r13\* | `suggestPurposes` in `server/prompts.ts` (`POST /api/suggest-purposes`), regenerate button |
| 2 | `[human specify]` → r14 | purpose picker / textarea in `src/components/GroupInspector.tsx` |
| 2 | `[tool modify]` r7_1 → r7_2 | `App.confirmPurpose` (appends to the purposes list) |
| 3 | `[model_2 generate]~` → r15\* | `findPassages` in `server/prompts.ts` (`POST /api/find-passages`), triggered by confirming r14; "Find more" reruns |
| 3 | `[tool match]` → r16\* | `anchorPassages` / `locateQuote` in `src/lib/anchor.ts` |
| 3 | `[tool translate]` → r17\* | `AIMark` overlay in `src/components/PageView.tsx` |
| 4 | `[human select]` r18, `[tool extract]` r19, `[human evaluate]` r20 | click AI mark → `src/components/AIInspector.tsx` |
| 4 | `[tool modify]` → r21\* + r17_2 | `App.evaluate` (status change re-renders the overlay) |
| 5 | `[human select]` r22, `[tool extract]` r23, `[human specify]` r24 | `AIInspector` note box |
| 5 | `[tool compose]` → r25 | `App.addNote` (`NoteRecord`) |
| 6 | `[tool translate]` → r26 | `src/components/Overview.tsx` |
| 6 | `[human select]` → r27, `[tool translate]` → r28 | `Overview` click → `App.jump` (scroll + flash) |

Types for every representation are in `src/types.ts`, commented with their identifiers.
