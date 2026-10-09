# NOTES — decisions the design did not determine

The design (`design.json`) gives six process expressions. It has no name
beyond "System X", and no goal, no descriptions, no representation
descriptions, no references and no images. Everything below was my choice.

## Interpreting the design

- **What the system is.** I read the identifiers (`webpage`, `input_data`, `actions`, `trace`, `scraped_data`, `script`, `explanation`, `debug_view`, `run_request`, `alert`) as describing a **programming-by-demonstration web scraper / web automation tool**.
- **No model steps.** Every transformation is `human` or `tool`. The experiment said to route model steps through `claude -p`, but there were none, so the app makes **no LLM calls** and has no provider function. All synthesis, explanation, matching and evaluation is deterministic code, as the design's `tool` actors require. If an explanation step were later changed to `[model translate]~`, it would get a single `callModel()` wrapper around `claude -p --output-format json` (started with `CLAUDECODE` unset) in the server.
- **Tool instances.** `tool_1` (extract, match, translate) is the "page/trace analysis" module. `tool_2` is the synthesizer, `tool_3` the explainer, `tool_4` the executor (used both by the debugger and for runs), and `tool_5` the run evaluator. Because `tool_1` does both *match* and *translate* in process 2, both functions live in `src/tools/match.ts`.
- **How processes connect.** These are four tabs of one app (Demonstrate · Program · Debug · Run) that share one page view and one program state. Process 2 (entity → highlight) and process 4 (trace editing) share the Program tab. Process 6 has no trigger of its own, so I made it run **automatically after every completed run** (it consumes `scraped_data_2` from process 5).
- **Extract timing.** `tool_1 extract` is recomputed live whenever an action is recorded, so trace and demo data appear immediately. *Generate program* runs `tool_2` and then `tool_3` in sequence, as one button.
- **Process 3's loop.** `[tool_4 modify]` folds each `step_result` into the debug view (current line, red outline on the current element, step-result record, rows so far), then waits for the next command. `next_step` is categorical: Step / Continue / Reset. Continue runs with a 120 ms delay between steps so you can watch it, and it pauses on any step that reports a problem.
- **Process 4's loop and versions.** The trace is edited in place, and *Regenerate* produces a candidate `script_2` + `explanation_2`, shown side by side with the current version. Human evaluate is **Accept** (becomes a new numbered version, earlier ones kept in a version bar and revertible) or **Discard** (back to the current version and its trace). Either way you return to the editing state, which is the loop back to `trace_1 + script_1 + explanation_1`. `scraped_data_1` is not recomputed after trace edits, because the design doesn't carry it through process 4.
- **Process 6 inputs.** `tool_5` uses only `script`, the current page (`webpage`) and `scraped_data_2`. Checks: no rows; a column empty in every row (and whether its selector matches anything on the current page); a column empty in some rows; duplicate rows; loop collections matching nothing on the current page. If no check fires, it shows an "info" line.

## Data formats

- `actions`: `{id, kind: scrape_text|scrape_link|click|enter|submit, selector, pageUrl, value, column?, field?, navigates?}`.
- `trace`: the same fields as table rows, plus inserted `goto` rows for the start page and any page reached without a recorded navigation.
- `script`: a JSON AST (`goto, enter, click, submit, scrape, forEachRow, forEachElement, paginate`), rendered as a small Python-like DSL with syntax highlighting (`src/tools/scriptText.ts`). Scrape lines carry the demonstrated value as an `# e.g.` comment.
- `explanation`: one line per statement, each a list of text parts and **entities** `{text, selector}`. Entities are the selectable `description_entity`.
- `matched_elements`: `{selector, count, rects}`. `step_result`: `{stmtId, kind, selector, matched, value, url, error, emitted rows}`.
- Scraped tables: a row is emitted when a field repeats, at the end of each loop element, and at the end of each input row. Input-row columns are prefixed onto each output row. Demonstration and runs use the same rule (`RowBuilder`).

## Synthesis rules (tool_2)

These are my own deterministic heuristics, not a search-based synthesizer:
1. **Element loop.** A run of scrapes whose positional paths differ only in one segment's `:nth-child` index, with ≥2 items that repeat the same per-item pattern, becomes `for each element in <collection>` with relative selectors. Segments that have a class or id drop their `:nth-child` for robustness.
2. **Pagination.** Blocks separated by navigating clicks on the same selector, with structurally equal bodies, become `for each page (next …, max 5)`.
3. **Row loop.** If any `enter` is bound to an input-data column, the whole program is wrapped in `for each row in input_data`.
A single example is never generalized.

## Selectors

- Scraped elements: positional path from `body` or the nearest id, `tag.class:nth-child(n)` per level, using at most two classes and ignoring the app's `__hx-*` highlight classes.
- Click/enter targets: the shortest unique option among `#id`, `tag[name=…]`, `tag.class`, falling back to the path.
- Readable entity names come from the last selector segment (class + tag noun, e.g. "title heading", "next link", "“q” field").

## Page access

- The server has an Express proxy `/api/page?url=`. It fetches the page, strips `<script>`, inline `on*` handlers, CSP/refresh metas and existing `<base>`, then injects a `<base href>` and highlight CSS. This makes the page same-origin so it can be instrumented and driven. Limits: only GET forms, no JavaScript-rendered content, no logins or cookies.
- All navigation (links, form submits, executor clicks) is intercepted and routed through the proxy.
- The built-in **sample site** "Booknook" (`server/sample.ts`) has 21 books, search, 4 per page, and a footer link that switches to a "redesigned" layout v2 with different classes, so alerts can be tested. It is the default start page.

## UI, layout, styling

- Two columns: the live page on the left (address bar + iframe + a mode banner), the tabbed panel on the right.
- Recording modes are buttons: Browse, Scrape text, Scrape link, Click, Enter text. In recording modes, hovered elements get a dashed blue outline, scraped ones a green outline. Entity matches are amber and the current debugger element is red.
- *Enter text* opens an inline dialog: choose an input-data column (showing row 1's value) or a fixed value.
- Input data is an editable grid with + Row, + Column and Paste CSV (comma or tab separated). Scraped data can be downloaded as CSV.
- Plain CSS with a system font and a neutral grey/blue palette. The script is shown in a dark code block.
- Runs offer *Run on all input rows* or *Run on first row only* (the `run_request` categories).

## Libraries and infrastructure

- Vite + React 19 + TypeScript, Express 5 run with `tsx`, Vitest + jsdom 25 (jsdom 27 fails to load on Node 20.17).
- Persistence is `localStorage` (input data, actions, program versions, current URL). There is no database.
- Tests: `tests/tools.test.ts` covers extract, synthesis (all three rules + no over-generalization), explanation, execution (all rows / first row), evaluation (clean run and layout-change alerts) and matching, against a jsdom fake site.
- `scripts/e2e.cjs` is a Playwright walkthrough of all six processes against the real UI. Playwright is not a dependency. I ran it once and every transformation was reached: 12 trace rows, a program with row/page/element loops, 4 elements highlighted for an entity, the debugger step result shown with its element highlighted, trace edit → regenerate → accept (v2), a run of 22 rows with no alerts, and a run after the redesign with 0 rows and two error alerts.

## Did the design remind me of a published system?

Yes. The combination of demonstration on a web page with an input-data table, a trace, a synthesized scraping program, a step-by-step natural-language explanation whose phrases highlight page elements, a step-through debugger, and alerts after runs strongly reminded me of **MIWA ("Mixed-Initiative Web Automation", Chen et al., CHI 2023)**. MIWA builds on the **WebRobot** programming-by-demonstration synthesizer (Dong et al., PLDI 2022). I also thought of related web-PBD tools such as Rousillon/Helena (Chasins et al.). I did not look any of them up, and I'm not certain of MIWA's exact feature set.

Choices that came from that background knowledge rather than from the design:
- Reading "System X" as a **web scraping/automation PBD tool** at all. The identifiers suggest it, but recognizing the overall shape made me confident.
- The **program DSL shape**: nested loops over input-data rows, over selected sibling elements, and a "click next" pagination loop. This mirrors WebRobot-style constructs (loops over data, selectors, and repeated clicks). The design only says `script: artifact formal`.
- Generalizing by **sibling-index variation in element paths** and needing **≥2 demonstrated examples** before generalizing, which is a WebRobot-like assumption.
- Making explanation **entities clickable to highlight matching page elements** (process 2). The design implies select → match → highlight, but tying entities to selectors in the explanation is how I remember MIWA's linked explanations.
- Framing the alerts around a **website change breaking selectors** (and building the "redesigned layout" switch to show it). The design only says `alert: evaluation language`.

Choices that are mine, not from memory of those systems: the specific heuristics (not WebRobot's speculative-rewriting synthesizer), the proxy approach, the Booknook sample site, the row-emission rule, the specific alert checks, the Accept/Discard version-history UI, the tab layout, and all styling.
