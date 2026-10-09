# System X: infographic authoring

![Screenshot of the rebuilt app](screenshot.webp)

This app turns a long document and a story goal into an editable storytelling infographic. It has five views: **Input → Story → Stylization → Layout → Canvas**.
It is implemented from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm run dev        # API on :8787 (Express) + UI on :5173 (Vite); open http://localhost:5173
# or
npm run build && npm start   # serves the built UI and the API on :8787
```

All model steps call the locally installed Claude Code CLI (`claude -p --output-format json --json-schema …`), started with `CLAUDECODE` removed from the environment.
That call lives in a single function, `callModel()` in `server/llm.ts`. Swap providers there.
Optional environment variables: `MODEL_1` and `MODEL_2` (a `--model` value for each model role), `CLAUDE_BIN`, and `PORT`.

Checks:

```bash
npm run typecheck && npm test     # tsc + vitest (validators, tool_1, tool_2, tool_3)
npm run smoke                     # every model operation against the running API (needs npm run dev)
npm run ui:live                   # drives every process through the UI with Playwright (needs npm run dev)
```

## Design → code

Representations are typed in `shared/types.ts` and held as fields of `Project` in `src/state.ts`. Each field is named after its identifier, without the version.
Generated outputs are validated in `shared/validate.ts` before they enter state. The checks: links use known relations and existing pieces; insight labels come from the fixed set; highlights must be verbatim substrings of their unit; charts are only for units with numbers, and their values must appear in the text; colors must be hex and fonts must come from the list; icon SVG is sanitized.

| Process | Step | Code |
|---|---|---|
| 1 Construct and refine story | `[model_1 extract]` → story_pieces + story_links | `extractStoryPieces` in `server/operations.ts`; triggered by "Construct story" in `src/views/InputView.tsx` |
| | `[model_1 extract]` → story_units + insight_labels | `extractStoryUnits` in `server/operations.ts` (runs right after the step above) |
| | `[human modify]` | `src/views/StoryView.tsx`: edit, add, delete, and reorder pieces and units; change labels; revert to the extracted story |
| 2 Visual encodings | `[model_1 extract]` → highlights | `extractHighlights`; triggered by "Confirm story & generate visual encodings" |
| | `[model_1 generate]~` → icon_keywords | `generateIconKeywords` |
| | `[model_1 translate]` → charts | `translateCharts`; rendered by `src/tools/chartSvg.ts` |
| | `[human modify]` highlights, icon keywords | `StoryView.tsx`: select text to add a highlight chip, × to remove one; keyword field on each piece |
| 3 Stylize and icons | `[model_1 generate]~` → style | `generateStyle`; runs automatically on first entering `src/views/StyleView.tsx` |
| | `[human modify]` → style_2 | color pickers and font menus in `StyleView.tsx` |
| | `[model_2 generate]~` → icons | `generateIcons` (separate system prompt and model role `model_2`, sanitized SVG); "Apply style & generate icons" |
| 4 Refresh colors (loop) | `[human specify]` refresh_request | "Suggest other colors" button in `StyleView.tsx` |
| | `[model_1 generate]~` → style_1 | `refreshColors`; earlier palettes are kept and can be restored |
| 5 Layout | `[tool_1 evaluate]` → layout_rankings | `scoreLayouts` in `src/tools/layoutScoring.ts` |
| | `[tool_2 generate]` → layout_blueprints | `generateBlueprints` in `src/tools/layoutOptimizer.ts` |
| | `[human select]` → layout_blueprint | blueprint cards in `src/views/LayoutView.tsx` |
| 6 Compose and edit | `[tool_3 compose]` → infographic | `composeInfographic` in `src/tools/compose.ts` (runs when a layout is selected) |
| | `[human modify]` | `src/views/CanvasView.tsx`: drag, resize, edit text, fonts, and colors, add text, annotations, and arrows, undo and redo |
| | `[tool_3 translate]` → svg_file | `exportSvg` in `src/tools/render.ts`; "Export SVG" |

`PLAN.md` holds the implementation plan. `NOTES.md` lists every decision the design left open.
