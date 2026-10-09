# PLAN — System X (infographic authoring)

The design has no references and no images. Every choice below that the design does not determine is my own default. Per the experiment instructions, these defaults were taken without waiting for confirmation.

## Stack (empty repository → minimal stack)

- One npm package. **Vite + React + TypeScript** frontend in `src/`, **Express** backend in `server/`, run with `tsx`.
- **Model provider:** `server/llm.ts → callModel(role, request)` is the only place that talks to a model. It runs
  `claude -p --output-format json --json-schema <schema> --tools "" --system-prompt <role prompt>`, starts it with
  `CLAUDECODE` removed from the environment, and reads `structured_output`. Swapping providers means changing only this function.
- **Persistence:** the project state lives in the browser, autosaves to `localStorage`, and can be exported or imported as a JSON file. The backend keeps no state.
- **Tests:** vitest for the deterministic tools (tool_1, tool_2, tool_3) and for output validators.

## Representations

| id | type | contents | file |
|---|---|---|---|
| source_text | `string` | uploaded .txt/.md or pasted document | src/types.ts (`Project.sourceText`) |
| story_goal | `string` | what the infographic should tell | `Project.storyGoal` |
| story_pieces | `StoryPiece[]` {id,title,summary} | main parts of the story (3–6) | src/types.ts |
| story_links | `StoryLink[]` {from,to,relation} | narrative relations; relation ∈ sequence, cause, contrast, elaboration, parallel | src/types.ts |
| story_units | `StoryUnit[]` {id,pieceId,text} | short text units inside each piece | src/types.ts |
| insight_labels | `InsightLabel` per unit ∈ value, trend, comparison, proportion, rank, distribution, qualitative | src/types.ts |
| highlights | `Highlight[]` {unitId,phrase} | phrases to emphasize; validated as exact substrings of the unit text | src/types.ts |
| icon_keywords | `IconKeyword[]` {pieceId,keyword} | one keyword per story piece | src/types.ts |
| charts | `ChartSpec[]` {unitId,type,title,data[{label,value}],unit} | only for units with numbers; values validated numeric and checked against the unit text; rendered as SVG | src/types.ts, src/components/ChartView.tsx |
| style | `Style` {palette{background,primary,secondary,accent,text,muted}, titleFont, bodyFont, tone, rationale} | colors and fonts | src/types.ts |
| refresh_request | `'refresh'` (button press) | request for other colors | Stylization view |
| icons | `Icon[]` {pieceId,keyword,svg} | sanitized SVG strings | src/types.ts |
| layout_rankings | `LayoutRanking[]` {layout,score,reasons} | scores for the 6 layout types | src/tools/layoutScoring.ts |
| layout_blueprints | `Blueprint[]` {layout,width,height,elements[{kind,ref,x,y,w,h}]} | candidate placements | src/tools/layoutOptimizer.ts |
| layout_blueprint | `Blueprint` | chosen one | `Project.blueprint` |
| infographic | `CanvasElement[]` | editable positioned elements | src/tools/compose.ts, src/views/CanvasView.tsx |
| svg_file | `string` (SVG) | export | src/tools/exportSvg.ts |

## Transformations

| # | actor op | implementation | file |
|---|---|---|---|
| P1.1 | model_1 extract → story_pieces + story_links | `POST /api/story/pieces` → `extractStoryPieces` | server/operations.ts |
| P1.2 | model_1 extract → story_units + insight_labels | `POST /api/story/units` → `extractStoryUnits` | server/operations.ts |
| P1.3 | human modify | Story view: edit or add/delete pieces and units, change labels | src/views/StoryView.tsx |
| P2.1 | model_1 extract → highlights | `extractHighlights` | server/operations.ts |
| P2.2 | model_1 generate~ → icon_keywords | `generateIconKeywords` | server/operations.ts |
| P2.3 | model_1 translate → charts | `translateCharts` | server/operations.ts |
| P2.4 | human modify highlights/icon keywords | Story view "Visual encodings" panel: select text to add a highlight, click to remove; keyword inputs | src/views/EncodingView.tsx |
| P3.1 | model_1 generate~ → style_1 | `generateStyle` | server/operations.ts |
| P3.2 | human modify → style_2 | color pickers + font menus | src/views/StyleView.tsx |
| P3.3 | model_2 generate~ → icons | `generateIcons` (separate model role "icon-artist", SVG output, sanitized) | server/operations.ts |
| P4.1 | human specify refresh_request | "Suggest other colors" button | src/views/StyleView.tsx |
| P4.2 | model_1 generate~ → style_1 (loop) | `refreshColors` (input: style_1 + story_pieces only); earlier palettes kept in a history strip | server/operations.ts |
| P5.1 | tool_1 evaluate → layout_rankings | `scoreLayouts` | src/tools/layoutScoring.ts |
| P5.2 | tool_2 generate → blueprints | `generateBlueprints` (constraint-based packing per layout) | src/tools/layoutOptimizer.ts |
| P5.3 | human select | Layout view: ranked previews, click to select | src/views/LayoutView.tsx |
| P6.1 | tool_3 compose → infographic | `composeInfographic` | src/tools/compose.ts |
| P6.2 | human modify | Canvas view: drag, edit text, color/font/size, add annotations, delete | src/views/CanvasView.tsx |
| P6.3 | tool_3 translate → svg_file | `exportSvg` + download | src/tools/exportSvg.ts |

## Views
There are five tabs, matching the goal: **Input → Story → Stylization → Layout → Canvas**. Each tab unlocks once its inputs exist.
The visual-encoding process (P2) runs in the Story view, in a right-hand panel.

## Discrepancy noted
In the P2 description, "the user can adjust … charts", but the expression keeps `charts_1` unchanged through the human step. Following the expression, charts are read-only in P2. Users can still restyle or move them on the canvas in P6.
model_2 is "an image generation model". No image model is available, so model_2 is a separate Claude CLI role that writes SVG markup.
