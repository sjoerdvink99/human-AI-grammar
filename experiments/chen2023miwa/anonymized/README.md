# Chart Deconstruction Workbench ("System X")

![Screenshot of the rebuilt app](screenshot.webp)

A browser app built from `design.json`. You bring an SVG chart and the CSV data behind it.
After you say which data field drives which visual channel, the workbench breaks the chart
down into an encoding table and a mark table. It then generates a small program that
redraws the chart, explains that program in plain sentences, and links each sentence back
to the chart. You can step through the program, edit the encodings and accept or revert the
regenerated code, re-run the program, and get a report on how faithfully the redrawn chart
matches the original.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tool pipeline tests on all bundled samples
npm run build      # type check + production build
npm run samples    # regenerate public/samples/*
```

Four samples are bundled: vertical bars, horizontal bars, a scatter plot (color and size), and a time-series line.
You can also upload your own `.svg` and `.csv`.

Every step in the design is a human or a tool step, so the app runs entirely in the browser.
It makes no model calls and needs no backend.

## Design → code

| Process | Step | Implemented by |
| --- | --- | --- |
| 1 | `[human specify]` → `r3*` channel hints | `HintEditor` in `src/components/Tables.tsx`, "Deconstruct chart" in `src/App.tsx` |
| 1 | `[tool_1 extract]` → `r4` encodings, `r5` marks | `extract()` in `src/tools/extract.ts` (SVG reading in `src/tools/svg.ts`) |
| 1 | `[tool_2 generate]` → `r6` code | `generateCode()` in `src/tools/generate.ts` |
| 1 | `[tool_3 translate]` → `r7` explanation | `explainCode()` in `src/tools/translate.ts` |
| 2 | `[human select]` → `r8` sentence | `ExplanationView` (`src/components/CodeViews.tsx`), `selectSentence` in `App.tsx` |
| 2 | `[tool_1 match]` → `r9` regions | `matchSentence()` in `src/tools/match.ts` + `measureAxis` in `SourceChart.tsx` |
| 2 | `[tool_1 translate]` → `r10` highlighted chart | overlay in `src/components/SourceChart.tsx` |
| 3 | `[human specify]` → `r12` stage | stage chips in the "Run & check" tab (`App.tsx`) |
| 3 | `[tool_4 execute]` → `r13` record | `executeUntil()` in `src/tools/execute.ts` |
| 3 | `[tool_4 modify]` → back to `r6 + r11` | `disposeSandbox()` in `src/tools/execute.ts` (sandbox torn down after every run) |
| 4 | `[human modify]` `r4_1 → r4_2` | editable `EncodingTable` (`src/components/EncodingTable.tsx`) |
| 4 | `[tool_2 generate]` → `r6_2`, `[tool_3 translate]` → `r7_2` | `regenerate` in `App.tsx` (same tool functions) |
| 4 | `[human evaluate]` → loop | "Review the change" panel: output preview, code diff (`src/tools/diff.ts`), new explanation, Accept / Revert / Keep editing; earlier versions stay available as chips |
| 5 | `[human specify]` → `r14` data source | "Use the dataset / Use values recovered from the chart" toggle |
| 5 | `[tool_4 execute]` → `r5_2` reproduced marks | `executeForMarks()` / `recoverData()` in `src/tools/execute.ts` |
| 6 | `[tool_5 evaluate]` → `r15` fidelity report | `evaluateFidelity()` in `src/tools/evaluate.ts`, runs automatically when `r5_2` is produced |

`r11` (output preview) is the full rendering of `r6`, produced by `executeToSvg()`.
Types for every representation are in `src/types.ts` and are named after their design identifiers.
