# System X — web automation by demonstration

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). Users demonstrate scraping, clicking and typing
on a website; the system synthesizes a script, explains it step by step, highlights what each
explained entity refers to, steps through it in a debugger, lets the user refine the demonstration
trace, runs the whole script, and flags data anomalies.

## Run

```bash
npm install
npm run dev          # http://localhost:5173  (app + bundled demo target sites under /sites)
npm test             # vitest: synthesizer, translator, interpreter, anomaly detector on the demo sites
npm run build        # type check + production bundle;  npm start serves it
npm run e2e          # with the dev server running: Playwright walkthrough of all six processes
```

Quick tour: pick **Scrape**, click the title and author of the first two books, switch to **Click**
and press *Next page*, switch back to **Scrape** and repeat on page 2. The explanation shows a
paginated loop; hover **title** to see every matched title highlighted. Open **Debug** and press
**Step**, or press **Run all**. Scrape *prices* instead to see anomaly alerts. For data-driven
form filling open **Input data → Use sample names**, go to **People Finder**, use **Type** on the
search field, **Click** Search, **Scrape** result names, and repeat for a second row.

## Design → code

| Process | Step | Implementation |
| --- | --- | --- |
| 1 Demonstrate and synthesize | human specify | mode toolbar + clicks in the page — `src/components/BrowserPane.tsx` |
| | tool_1 extract | `extract()` → trace row + scraped value — `src/lib/recorder.ts`, `src/lib/xpath.ts` |
| | tool_2 generate | `synthesize()` — `src/lib/synthesizer.ts` |
| | tool_3 translate | `explain()` — `src/lib/translator.ts` |
| 2 Inspect visual correspondence | human select | hover an entity — `src/components/ExplanationPanel.tsx` |
| | tool_1 match | `matchElements()` — `src/lib/resolve.ts` |
| | tool_1 translate | `highlight()` overlay — `src/lib/highlighter.ts` |
| 3 Step-through debugging | human specify | **Step** button — `src/components/DebugPanel.tsx` |
| | tool_4 execute | `execute()` async generator, one statement per `next()` — `src/lib/interpreter.ts` |
| | tool_4 modify | debug view update (`step()` in `src/App.tsx`, `DebugPanel.tsx`) |
| 4 Refine and resynthesize | human modify | undo / redo / edit / delete / continue demonstrating — `src/components/TracePanel.tsx` |
| | tool_2 generate, tool_3 translate | `commit()` → `makeVersion()` in `src/App.tsx` |
| | human evaluate | **Keep / Revert** banner with changed steps — `src/App.tsx` |
| 5 Execute full automation | human specify | **Run all** — `src/components/OutputPanel.tsx` |
| | tool_4 execute | `runAll()` in `src/App.tsx` → `execute()` + `TableBuilder` (`src/lib/table.ts`) |
| 6 Detect scraping anomalies | tool_5 evaluate | `AnomalyDetector` — `src/lib/anomaly.ts` |

Representations: `src/lib/types.ts` (input_data, actions, trace, scraped_data, alert),
`src/lib/dsl.ts` (script), `src/lib/translator.ts` (explanation, description_entity),
`src/lib/interpreter.ts` (step_result), `src/components/DebugPanel.tsx` (debug_view).

The design has no `model` actor, so nothing calls a model. `server/model.ts` holds a single
provider-swappable `callModel()` (local Claude Code CLI) for future use; see NOTES.md.
