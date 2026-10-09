# System X — web automation by demonstration

![Screenshot of the rebuilt app](screenshot.webp)

You demonstrate a task on a web page: type values from an input table, click
through pages, and scrape example items. The app records a trace, synthesizes
a program that generalizes it (row loops, element loops, pagination), and
explains the program step by step. From there you can find the explanation's
phrases on the page, step through the program in a debugger, edit the trace and
regenerate, run the program on all inputs, and get automatic alerts about
suspicious results.

Built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and
`NOTES.md` for decisions the design left open.

## Run

```bash
npm install
npm run dev        # server :3001 + Vite :5173  → open http://localhost:5173
# or
npm run build && npm start   # → http://localhost:3001
npm test           # unit tests for the tools (vitest + jsdom)
```

The app starts on a built-in sample site (`/sample/`, "Booknook") with a search
form and paginated results. You can type another URL in the address bar. Pages
are fetched through a server proxy that removes scripts, so script-heavy sites
show as static renderings. The sample site's footer link switches to a
"redesigned" layout, which lets you see the run alerts.

Quick tour: **1 · Demonstrate** → *Enter text* → click the search field →
Record (column `query`) → *Click* → click Search → *Scrape text* → click the
title and price of the first two books → *Click* → Next → *Scrape text* → the
same four elements on page 2 → **Generate program**.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[human specify]` → `actions_1*` | recording modes in `src/components/PageFrame.tsx` (click/submit handlers), `EnterDialog` in `src/App.tsx` |
| 1 | `[tool_1 extract]` → `trace_1`, `scraped_data_1` | `extract()` in `src/tools/extract.ts` |
| 1 | `[tool_2 generate]` → `script_1` | `synthesizeScript()` in `src/tools/synthesize.ts` |
| 1 | `[tool_3 translate]` → `explanation_1` | `explainScript()` in `src/tools/explain.ts` |
| 2 | `[human select]` → `description_entity_1` | entity buttons in `ExplanationView` (`src/components/ProgramViews.tsx`), `selectEntity` in `App.tsx` |
| 2 | `[tool_1 match]` → `matched_elements_1` | `matchEntity()` in `src/tools/match.ts` |
| 2 | `[tool_1 translate]` → `highlighted_view_1` | `highlightMatches()` in `src/tools/match.ts` |
| 3 | `[human specify]` → `next_step_1` | Step / Continue / Reset in `src/components/DebugPanel.tsx` |
| 3 | `[tool_4 execute]` → `step_result_1` | `executeScript()` async generator in `src/tools/execute.ts` |
| 3 | `[tool_4 modify]` → `debug_view_1` (loop) | `applyStepToDebugView()` in `DebugPanel.tsx` |
| 4 | `[human modify]` → `trace_2` | editable `TraceTable` in `ProgramViews.tsx` (Program tab) |
| 4 | `[tool_2 generate]` → `script_2` | `synthesizeScript()` via `regenerate` in `App.tsx` |
| 4 | `[tool_3 translate]` → `explanation_2` | `explainScript()` via `buildVersion` in `App.tsx` |
| 4 | `[human evaluate]` → back to `trace_1 + script_1 + explanation_1` | side-by-side compare, Accept / Discard, version bar in `App.tsx` |
| 5 | `[human specify]` → `run_request_1` | Run on all rows / first row (Run tab, `App.tsx`) |
| 5 | `[tool_4 execute]` → `scraped_data_2` | `runToCompletion()` in `src/tools/execute.ts` |
| 6 | `[tool_5 evaluate]` → `alert_1` | `evaluateRun()` in `src/tools/evaluate.ts`, triggered after each run |

Representation types are in `src/types.ts`, named after the design identifiers.
