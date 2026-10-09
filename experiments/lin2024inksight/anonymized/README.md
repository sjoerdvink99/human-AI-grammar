# System X — chart annotation & story builder

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Brush a region of a chart; deterministic tools compute
facts about it, a model rewrites them into a caption, and the caption is split into anchored chart
annotations. Related parts of the chart can be suggested, annotations edited and moved, and
annotations composed into a story graph.

## Run

```bash
npm install
npm run dev        # API on :8787 (tsx watch) + Vite on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
npm test           # vitest (tools + model validation with an echo provider)
```

Model calls use the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed
from the environment, no tools). Swap the provider in `server/model.ts` (`callModel`, `MODEL_PROVIDER`).
Optional env: `CLAUDE_BIN`, `CLAUDE_MODEL`, `PORT`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `(r1 visual) + (r2 record)` | `web/src/components/ChartView.tsx` renders r2 (`ChartSpec`, `web/src/datasets.ts`) |
| 1 | `[human select]` → r3 | brush on `ChartView` (`onBrush`) |
| 1 | `[tool_1 assign]` → r4 | `assignSelectionKind` in `shared/tools.ts` |
| 1 | `[tool_1 select]` → r5 | `selectRows` |
| 1 | `[tool_2 select]` → r6* | `selectFactTypes` |
| 1 | `[tool_2 extract]` → r7* | `extractFacts` |
| 1 | `[tool_3 translate]` → r8* | `translateFacts` |
| 1 | `[model modify]~` → r9 | `POST /api/caption` → `modifyCaption` → `callModel` (`server/model.ts`) |
| 1 | `[tool_4 compose]` → r9 + r10* + r11* | `composeAnnotations` |
| 2 | `[tool_2 expand]` → r12* | `expandSegments` (button “Suggest related annotations”) |
| 2 | `[tool_2 extract]` → r13* | `extractSegmentFacts` |
| 2 | `[tool_3 translate]` → r14* | `translateFacts` |
| 2 | `[model modify]~` → r15* | `POST /api/suggestions` → `modifySuggestions` |
| 2 | `[tool_4 compose]` → r16* | `composeSuggestions` |
| 2 | `[human select]` → r17*, `[human modify]` → r16_2 | checkboxes + text fields in `SuggestionsPanel` (`components/Panels.tsx`) |
| 3 | `[human modify]` r9 → r9_2 | `CaptionPanel` (versions kept) |
| 4 | `[human select]` → r18*, `[human compose]` → r19 | `AnnotationList` checkboxes, `addToStory` in `App.tsx` |
| 5 | `[human modify]` r19 → r19_2 | `StoryGraph.tsx` (drag, connect, relabel, delete; versions + undo) |
| 6 | `[human select]` → r20, `[human modify]` → r11_2 + r10_2 | click an annotation; `AnnotationEditor` text; drag anchor dot / label in `ChartView` |
