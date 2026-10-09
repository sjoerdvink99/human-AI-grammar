# Plan — System X (web automation by demonstration)

Design: `design.json` (6 processes, no references, no images). Every actor in the design is a
`human` or a `tool`; there is **no `model` step**, so no step calls an LLM. A provider-swappable
`callModel()` (Claude Code CLI) is still provided in `server/model.ts` as requested, but nothing in
the design routes through it (see NOTES.md).

## Stack (repository was empty — recommended default taken)

- Node 20 + TypeScript. One Express server (`server/index.ts`) that
  - serves bundled **demo target websites** under `/sites/*` (server-rendered HTML: a paginated
    book catalogue with detail pages, and a people-search form for data-driven form filling), and
  - mounts Vite in middleware mode (dev) or serves `dist/` (prod), so the app and the target site are
    **same-origin** and the app can record from / highlight inside the site's iframe. This stands in
    for `tool_1` "browser extension".
- Frontend: React 18 + Vite, plain CSS. No state library: one `useReducer`-style store in `App.tsx`.
- Tests: Vitest (+ jsdom for the interpreter).
- Persistence: none beyond the session (localStorage autosave of trace + input data).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| webpage | live iframe on `/sites/...` + current URL | the website being automated | `src/components/BrowserPane.tsx` |
| input_data | `InputData {columns, rows}` | optional uploaded CSV | `src/lib/types.ts`, `src/lib/csv.ts` |
| actions | `DemoAction[]` (record*) | raw DOM events the user performs in a demo mode | `src/lib/types.ts` |
| trace | `TraceRow[]` (table) | recorded action sequence: #, action, target xpath, label, value/column/row, URL | `src/lib/recorder.ts` |
| scraped_data | `DataTable {columns, rows}` | values scraped during demo (v1) / full run (v2) | `src/lib/table.ts` |
| script | `Program` AST + pretty printed DSL | synthesized automation program | `src/lib/dsl.ts`, `src/lib/synthesizer.ts` |
| explanation | `ExplanationLine[]` with entity segments | numbered NL steps | `src/lib/translator.ts` |
| description_entity | `EntityRef` | the hovered entity (label + selector + loop context) | `src/components/ExplanationPanel.tsx` |
| matched_elements | `Element[]` + rects | elements located by the entity's xpath | `src/lib/highlighter.ts` |
| highlighted_view | overlay boxes inside iframe | webpage with matches highlighted | `src/lib/highlighter.ts` |
| debug_view | `DebugState` | current statement, highlighted element, bindings, results | `src/components/DebugPanel.tsx` |
| next_step | button "Step" | command to run next statement | `DebugPanel.tsx` |
| step_result | `StepResult` record | stmt id, op, target, value, ok/error | `src/lib/interpreter.ts` |
| run_request | button "Run all" | command to run the whole program | `src/components/OutputPanel.tsx` |
| alert | `Alert {kind, message, stmtId, traceIndex}` | warning text | `src/lib/anomaly.ts` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| P1 | human specify (demonstrate) | mode toolbar (Browse/Scrape/Click/Type) + clicking in iframe | `BrowserPane.tsx` |
| P1 | tool_1 extract | `recordAction()` → xpath, label, value → trace row + scraped value | `recorder.ts` |
| P1 | tool_2 generate | `synthesize(trace)` loop-folding anti-unification synthesizer | `synthesizer.ts` |
| P1 | tool_3 translate | `explain(program)` grammar templates | `translator.ts` |
| P2 | human select | hover entity span in explanation | `ExplanationPanel.tsx` |
| P2 | tool_1 match | `matchEntity(doc, entity)` | `highlighter.ts` |
| P2 | tool_1 translate | `highlight(doc, elements)` overlay | `highlighter.ts` |
| P3 | human specify | "Step" button | `DebugPanel.tsx` |
| P3 | tool_4 execute | `Interpreter.step()` | `interpreter.ts` |
| P3 | tool_4 modify | debug view update (current stmt, highlight, results); loop back to Step | `DebugPanel.tsx` |
| P4 | human modify | trace table: undo/redo/delete/edit/add (continue demo) | `TracePanel.tsx` |
| P4 | tool_2 generate | `synthesize(trace_2)` | `synthesizer.ts` |
| P4 | tool_3 translate | `explain(script_2)` | `translator.ts` |
| P4 | human evaluate | Keep / Revert banner comparing with previous version; loop | `App.tsx`, `VersionBanner.tsx` |
| P5 | human specify | "Run all" button | `OutputPanel.tsx` |
| P5 | tool_4 execute | `Interpreter.runAll()` → scraped_data_2 | `interpreter.ts` |
| P6 | tool_5 evaluate | `detectAnomalies()` during and after the run | `anomaly.ts` |

## Open choices (defaults taken)

- Target sites: bundled demo sites (same-origin) instead of a real browser extension on arbitrary sites.
- Layout: browser on the left; explanation on the right with tabs Trace / Script / Debug below; data
  strip (input data, output, alerts) at the bottom.
- Script DSL: small custom language (`foreach`, `foreachRow`, `paginate`, `scrape`, `click`,
  `enter`, `goBack`, `goto`), shown with lightweight syntax colouring.
- Output table shaping: a new row starts when a column already filled in the current row is written again.
