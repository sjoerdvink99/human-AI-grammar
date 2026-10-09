# System X — text to infographic

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar design). You paste a source text and a story goal. A model pulls out the story structure, highlights, icon keywords, charts and a visual style, and draws icons. Deterministic layout tools rank layout templates and produce blueprints. You pick one, edit the composed infographic directly, and export it as SVG.

## Run

```bash
npm install
npm run dev        # Express API on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # serves dist/ and the API on http://localhost:8787
npm test           # vitest: validators, layout tools, composer
npm run typecheck
```

All model steps call the locally installed Claude Code CLI (`claude -p --output-format json`, launched with `CLAUDECODE` removed). They all go through `callModel()` in `server/llm.ts`, so you can swap the provider in that one function. `MODEL_1` / `MODEL_2` env vars pick the CLI model alias for each model role (default `sonnet`).

## Where each part of the design lives

Representations are typed in `shared/types.ts`. Their names follow the design identifiers, without version suffixes. All of them are held in one app state (`web/src/state.ts`), which is saved to localStorage.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `source_text + story_goal → [model_1 extract] → story_pieces* + story_links` | `extractStory` in `server/steps.ts`, `POST /api/extract-story`, triggered by "Extract story" in `web/src/components/StoryStep.tsx` |
| 1 | `→ [model_1 extract] → story_units* + insight_labels*` | `extractUnits` in `server/steps.ts`, `POST /api/extract-units` (runs right after the first step) |
| 1 | `[human modify] → story_pieces_2, story_units_2` | inline editing and deletion in `StoryStep.tsx` (`editPiece`/`editUnit`/`delete*` in `state.ts`); the links graph is shown in `StoryGraph.tsx` |
| 2 | `[model_1 extract] → highlights*` | `extractHighlights`, `POST /api/extract-highlights`, from `VisualsStep.tsx` |
| 2 | `[model_1 generate]~ → icon_keywords*` | `generateIconKeywords`, `POST /api/generate-icon-keywords` |
| 2 | `[model_1 translate] → charts*` | `translateCharts`, `POST /api/translate-charts`; specs are drawn by `chartSvg` in `shared/svg.ts` |
| 2 | `[human modify] → highlights_2, icon_keywords_2` | "Use selection" (pick a span in the unit text) and keyword inputs in `VisualsStep.tsx` |
| 3 | `[model_1 generate]~ → style_1` | `generateStyle`, `POST /api/generate-style`, from `StyleStep.tsx` |
| 3 | `[human modify] → style_2` | style form (palette, colours, fonts, icon style, radius, headline) in `StyleStep.tsx` |
| 3 | `[model_2 generate]~ → icons*` | `generateIcons` (separate "icon illustrator" system prompt and model role), `POST /api/generate-icons` |
| 4 | `[human specify] → refresh_request` | "↻ Suggest another style" button in `StyleStep.tsx` |
| 4 | `[model_1 generate]~ → style_1` (loop) | `refreshStyle`, `POST /api/refresh-style`; earlier suggestions are kept as chips (`styleHistory`) |
| 5 | `[tool_1 evaluate] → layout_rankings` | `evaluateLayouts` in `shared/layout.ts` |
| 5 | `[tool_2 generate] → layout_blueprints*` | `generateBlueprints` in `shared/layout.ts` (top 4 templates) |
| 5 | `[human select] → layout_blueprint` | clicking a blueprint card in `web/src/components/LayoutStep.tsx` |
| 6 | `[tool_3 compose] → infographic_1` | `composeInfographic` in `shared/compose.ts` |
| 6 | `[human modify] → infographic_2` | drag, inspector, delete, undo in `web/src/components/InfographicStep.tsx` |
| 6 | `[tool_3 translate] → svg_file` | `exportSvg` in `shared/compose.ts` + "Export SVG" download |

Validation of generative outputs is in `server/validate.ts`. Highlights must be exact spans of their unit. Insight labels must come from a fixed set. Charts may only use valid types and numeric data. Styles must use hex colours and a fixed font list. Icon SVG is sanitized. When the model returns invalid JSON, the call is retried once and the validation error is fed back to the model.
