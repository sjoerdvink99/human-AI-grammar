# PLAN — System X (text → infographic authoring)

The design has no goal, description, representation notes, references or images. From the expressions I infer:
a user pastes a source text and states a story goal; a model extracts the story structure; the user edits it;
the model derives highlights, icon keywords and charts; a style and icons are generated; deterministic code ranks
layout templates and produces blueprints; the user picks one; the infographic is composed, hand-edited, and exported as SVG.

Per the experiment instructions, I did not wait for confirmation; recommended defaults below were taken.

## Stack (empty repo)

- `server/` Node 20 + Express + TypeScript (run with `tsx`). All model steps go through **one function** `callModel()` in
  `server/llm.ts`, which spawns `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- `web/` Vite + React + TypeScript. State kept in one React reducer (`web/src/state.ts`), persisted to localStorage.
- Tests: `vitest` for deterministic tools (layout evaluation, blueprints, compose, SVG export) and JSON validation.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| source_text | `string` | pasted article/report | `shared/types.ts` / `AppState.source_text` |
| story_goal | `string` | what the infographic should communicate | `AppState.story_goal` |
| story_pieces | `StoryPiece[]` `{id, title, text}` | ordered narrative segments relevant to the goal | `shared/types.ts` |
| story_links | `StoryLinks` `{edges:[{from,to,relation}]}` over piece ids | narrative structure graph | `shared/types.ts` |
| story_units | `StoryUnit[]` `{id, pieceId, text}` | short self-contained facts, one per insight | `shared/types.ts` |
| insight_labels | `InsightLabel[]` `{unitId, label}` label ∈ {value, proportion, comparison, trend, rank, distribution, other} | fixed set, validated | `shared/types.ts` |
| highlights | `Highlight[]` `{unitId, text}` | key phrase/number in a unit (must be a substring of the unit text — enforced) | `shared/types.ts` |
| icon_keywords | `IconKeyword[]` `{unitId, keyword}` | one concrete noun per unit to draw | `shared/types.ts` |
| charts | `ChartSpec[]` `{unitId, type, title, data[{label,value}], valueSuffix}` rendered to SVG by `Chart.tsx` | `shared/types.ts` |
| style | `Style` `{name, palette[5], background, text, fontFamily, titleFont, iconStyle, corner}` | validated hex colours, fixed fonts | `shared/types.ts` |
| refresh_request | button click (categorical: `"refresh"`) | — | `StyleStep.tsx` |
| icons | `Icon[]` `{unitId, keyword, svg}` sanitized SVG | `shared/types.ts` |
| layout_rankings | `LayoutRanking[]` `{templateId, score, reasons[]}` | `shared/layout.ts` |
| layout_blueprints / layout_blueprint | `Blueprint` `{templateId, width, height, regions[{id, kind, unitId?, x,y,w,h}]}` | `shared/layout.ts` |
| infographic | `Infographic` `{width,height,background, elements[]}` (text/rect/chart/icon/line elements) | `shared/compose.ts` |
| svg_file | `string` SVG markup, downloaded | `shared/compose.ts` |

## Transformations

| process | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | model_1 extract → story_pieces + story_links | `POST /api/extract-story` → `extractStory()` | `server/steps.ts` |
| P1 | model_1 extract → story_units + insight_labels | `POST /api/extract-units` → `extractUnits()` | `server/steps.ts` |
| P1 | human modify pieces/units | `StoryEditor` (inline text editing, delete) | `web/src/components/StoryStep.tsx` |
| P2 | model_1 extract → highlights | `extractHighlights()` | `server/steps.ts` |
| P2 | model_1 generate~ → icon_keywords | `generateIconKeywords()` | `server/steps.ts` |
| P2 | model_1 translate → charts | `translateCharts()` | `server/steps.ts` |
| P2 | human modify highlights/keywords | `VisualsEditor` | `web/src/components/VisualsStep.tsx` |
| P3 | model_1 generate~ → style | `generateStyle()` | `server/steps.ts` |
| P3 | human modify style | `StylePanel` form (colour pickers, fonts) | `web/src/components/StyleStep.tsx` |
| P3 | model_2 generate~ → icons | `generateIcons()` (separate "icon artist" prompt/config) | `server/steps.ts` |
| P4 | human specify refresh_request | "Suggest another style" button | `StyleStep.tsx` |
| P4 | model_1 generate~ → style (loop) | `refreshStyle()`; earlier styles kept in history | `server/steps.ts` |
| P5 | tool_1 evaluate → layout_rankings | `evaluateLayouts()` | `shared/layout.ts` |
| P5 | tool_2 generate → blueprints | `generateBlueprints()` | `shared/layout.ts` |
| P5 | human select blueprint | `LayoutGallery` (click a thumbnail) | `web/src/components/LayoutStep.tsx` |
| P6 | tool_3 compose → infographic | `composeInfographic()` | `shared/compose.ts` |
| P6 | human modify infographic | `Canvas` (drag, inline text edit, colour, delete) | `web/src/components/InfographicStep.tsx` |
| P6 | tool_3 translate → svg_file | `exportSvg()` + download | `shared/compose.ts` |

## UI

A stepper app with five tabs following the processes: 1 Story → 2 Visuals → 3 Style & Icons → 4 Layout → 5 Infographic.
Each model step has a loading state, error display, and a regenerate button; results stay editable before moving on.

## Open choices and defaults taken

- Model provider: Claude Code CLI (`claude -p`), model_1 = default model (`sonnet`), model_2 = same CLI with an icon-specific prompt, swappable in `llm.ts`.
- Icons: model_2 draws SVG icons (no image model available); sanitized before use.
- Charts: model outputs a chart spec; our renderer draws it (bar, pie/donut, line, big-number, pictogram).
- Persistence: localStorage only.

(Paths updated after implementation: deterministic tools live in `shared/` so the browser and the tests share them.)
