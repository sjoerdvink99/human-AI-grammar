# PLAN — System X (web-automation by demonstration)

The design has six processes and no goal or description text, no representation
descriptions, no references and no images. Read together, they describe a
**programming-by-demonstration web scraper**: a user demonstrates actions on a
web page (with a table of input data), deterministic tools turn the recorded
actions into a trace, synthesize a program, and explain it in prose; the user
can inspect explanation entities on the page, step through the program in a
debugger, edit the trace and regenerate, run the program on all inputs, and get
automatic alerts about suspicious results.

**Every transformation is a `tool` or `human` step. There are no `model` steps**,
so no LLM call is required. (The experiment instruction to route model steps
through `claude -p` therefore has nothing to apply to; see NOTES.md.)

## Stack (empty repo → proposed minimal stack, taken as default)

- Frontend: Vite + React + TypeScript (single page).
- Backend: Express (TypeScript via `tsx`): page proxy (so the demonstrated page is
  same-origin and can be instrumented) and a built-in sample website.
- Tests: Vitest (+ jsdom for DOM-dependent tools).
- Persistence: browser `localStorage`.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| webpage | `PageFrame` (iframe, same-origin via `/api/page?url=`) | the live rendered page being demonstrated on / automated | `src/components/PageFrame.tsx` |
| input_data | `InputData {columns, rows}` | user table whose values are typed into the page (e.g. search queries) | `src/types.ts`, `src/components/InputDataTable.tsx` |
| actions | `Action[]` (record collection) | recorded demonstration steps: scrape text/link, click, enter, submit, with selector, value, page URL, column binding, field name | `src/types.ts` |
| trace | `TraceRow[]` (tabular) | normalized action table incl. inserted `goto` rows | `src/tools/extract.ts`, `src/components/TraceTable.tsx` |
| scraped_data | `DataTable {columns, rows}` | v1: values scraped during demonstration; v2: output of a full run | `src/components/DataTableView.tsx` |
| script | `Stmt[]` AST + DSL text | synthesized program (row loops, element loops, pagination) | `src/tools/synthesize.ts`, `src/tools/scriptText.ts`, `src/components/ScriptView.tsx` |
| explanation | `ExplLine[]` | step-by-step prose with clickable entity phrases bound to selectors | `src/tools/explain.ts`, `src/components/ExplanationView.tsx` |
| description_entity | `Entity {text, selector}` | entity phrase the user clicked in the explanation | `src/App.tsx` state |
| matched_elements | `MatchedElements {selector, count, rects}` | elements on the page matching the entity | `src/tools/match.ts` |
| highlighted_view | page with highlight overlay | translate of matched elements into outlines on the page | `src/tools/match.ts` (`highlightMatches`) |
| debug_view | `DebugView` | current line, current element, collected rows, step log | `src/components/DebugPanel.tsx` |
| next_step | `'step' \| 'continue' \| 'reset'` | debugger command | `src/components/DebugPanel.tsx` |
| step_result | `StepResult` record | statement id, kind, selector, match count, value, URL, error | `src/tools/execute.ts` |
| run_request | `'all_rows' \| 'first_row'` | run command | `src/components/RunPanel.tsx` |
| alert | `Alert[]` (language) | warnings about the run (empty columns, zero rows, broken selectors on page, duplicates) | `src/tools/evaluate.ts` |

## Transformations (process order)

| Process | Actor · op | Function / component | File |
| --- | --- | --- | --- |
| 1 | human specify | recording modes (Scrape text / Scrape link / Click / Enter) on the page | `PageFrame.tsx`, `DemonstratePanel.tsx` |
| 1 | tool_1 extract | `extractTrace(actions, inputData)` → trace + scraped_data_1 | `src/tools/extract.ts` |
| 1 | tool_2 generate | `synthesizeScript(trace)` | `src/tools/synthesize.ts` |
| 1 | tool_3 translate | `explainScript(script)` | `src/tools/explain.ts` |
| 2 | human select | click an entity phrase in the explanation | `ExplanationView.tsx` |
| 2 | tool_1 match | `matchEntity(doc, entity)` | `src/tools/match.ts` |
| 2 | tool_1 translate | `highlightMatches(doc, matched)` | `src/tools/match.ts` |
| 3 | human specify | Step / Continue / Reset buttons | `DebugPanel.tsx` |
| 3 | tool_4 execute | `executeScript()` async generator, one primitive per `next()` | `src/tools/execute.ts` |
| 3 | tool_4 modify | `applyStepToDebugView()` (current line, element highlight, log) — loop back | `DebugPanel.tsx` |
| 4 | human modify | editable trace table (edit selector/field/column/value, delete, reorder) | `TraceTable.tsx` |
| 4 | tool_2 generate | `synthesizeScript(trace_2)` | `synthesize.ts` |
| 4 | tool_3 translate | `explainScript(script_2)` | `explain.ts` |
| 4 | human evaluate | side-by-side compare, Accept / Discard → back to current version (history kept, revertible) | `ProgramPanel.tsx` |
| 5 | human specify | Run on all rows / first row | `RunPanel.tsx` |
| 5 | tool_4 execute | `runToCompletion()` → scraped_data_2 | `execute.ts` |
| 6 | tool_5 evaluate | `evaluateRun(script, doc, scrapedData2)` — triggered automatically after each run | `src/tools/evaluate.ts` |

## Images

None in the design.

## Open choices and defaults taken

- Model provider: none needed (no model steps).
- Page access: server-side proxy that strips scripts and injects highlight CSS; navigation (links, GET forms) intercepted and routed through the proxy.
- Demo content: built-in sample bookstore at `/sample/` with search and pagination, plus a "redesigned layout" switch to exercise alerts.
- Layout: left = browser (address bar + page), right = tabbed panel (Demonstrate · Program · Debug · Run).
- Persistence: localStorage.
- Process 4 loop: Accept makes v2 current (v1 kept in history); Discard returns to v1. Both return to the editing state.
- Process 6 trigger: runs automatically at the end of every process 5 run.
