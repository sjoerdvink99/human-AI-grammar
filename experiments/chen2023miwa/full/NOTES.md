# NOTES — decisions the design did not determine

The design (`design.json`) fixes six processes, their representations and actors (tool_1 … tool_5
plus the human). It includes no references, no images, and **no `model` actor**. Everything below
is my choice.

## Model provider

- No step in the design is a model step: synthesis (tool_2), translation (tool_3), interpretation
  (tool_4) and anomaly detection (tool_5) are all deterministic tools, so the application calls no
  LLM. Using a model for, say, the explanation would have added a step the design does not have.
- As instructed, a single provider-swappable function `callModel(prompt, {system})` lives in
  `server/model.ts`. It runs `claude -p <prompt> --output-format json` with `CLAUDECODE` removed
  from the environment, and returns `result`. I checked it once by hand (it answered "ok"). Nothing
  calls it.

## Architecture and libraries

- Stack: Node 20, TypeScript, React 18 with Vite, and one Express server. Tests use Vitest with
  jsdom 24; jsdom 27 needs a newer Node. Playwright drives the browser walkthrough
  (`tests/e2e/walkthrough.mjs`). There is no state library: state is React `useState` in `App.tsx`.
- **tool_1 "browser extension"**: a real extension can't be shipped and tested inside a web app,
  so the target website runs in an `<iframe>` served from the **same origin**. The app attaches
  recording listeners to the iframe document and draws highlight overlays inside it. As a result
  only same-origin sites can be automated.
- **Target websites**: two bundled, server-rendered demo sites (`server/sites.ts`):
  - *Bookshelf*: 16 books over 3 pages, with a Next link and detail pages.
  - *People Finder*: a GET search form with a results table.
  Both contain deliberate data quirks for the anomaly detector: an empty price, a missing price
  element that shifts the layout, a "EUR 11,50" price, a differently formatted phone number, and
  an empty email. There is no proxy for arbitrary URLs. The address bar does accept any URL, but
  cross-origin pages cannot be recorded.
- **Persistence**: the trace, input data and chosen site are saved to `localStorage`. There is no
  server-side storage.

## Data formats

- **actions**: `DemoAction {type, url, element, source}`, with types `goto | scrape | click | enter | goBack`.
- **trace**: `TraceRow {id, type, url, steps[], value, source}`. `steps` is an absolute element
  path: one `{tag, index, label}` per ancestor, with positional indices among same-tag siblings.
  The label is the element's first class name. If there is none, it falls back to aria-label, name
  or placeholder. An only child of a classed parent takes the parent's label. Otherwise it is a
  noun for the tag. Links and buttons get "link" or "button" appended ("next link").
- **input_data**: parsed CSV `{name, columns, rows}`, using my own small RFC-4180-style parser. A
  sample file of last names is built in.
- **Enter source**: `{type:'column', column, row}` or `{type:'literal', text}`. In the script,
  `row: null` means "the current row of the enclosing data loop".
- **script**: a small custom DSL with an AST in `src/lib/dsl.ts` and a pretty-printer:
  `goto`, `scrape(sel) -> "column"`, `click`, `enter(sel, source)`, `goBack`,
  `foreach v in collection from i {…}`, `foreachRow row in input from i {…}` and
  `paginate(next = sel) {…}`. Selectors are XPath-like and may be relative to a loop variable
  (`book/h3[1]/a[1]`).
- **scraped_data**: `{columns, rows}`. Each scrape statement owns one column, named after its
  element label and de-duplicated ("title 2"). A new row starts when a column that is already
  filled is written again. Input values are "context" columns (`last_name (input)`) that carry
  into the new rows. scraped_data_1 is rebuilt from the trace using the current script's columns;
  scraped_data_2 comes from Run all.
- **step_result**: `{n, stmtId, op, xpath, value, column, ok, error, url, bindings, row}`. Loop
  iterations and page turns also produce step results, so stepping visibly enters each item.
- **alert**: `{kind, message, stmtId, traceIds}`, with kinds `missing-element`, `duplicate-scrape`,
  `empty-value` and `inconsistent-format`.

## Algorithms

- **Synthesizer (tool_2)** — my own folding algorithm based on anti-unification:
  - It starts with one statement per trace row.
  - It repeatedly replaces the repetition that covers the most statements:
    - k-statement blocks repeated at least twice that differ in exactly one positional index of
      one absolute path, increasing by 1 → `foreach`.
    - Blocks that differ only in the input row (+1) → `foreachRow`.
    - `X, click(N), X [, click(N), X]* [, click(N)]` → `paginate`.
  - Loop bodies are folded recursively, and loop variables are matched up to renaming, so nested
    loops form (rows × results, pages × items).
  - Loop variables are named after the collection element's label (`book`, `person`).
  - "Incremental" here means it re-synthesizes after every recorded action or trace edit. It
    re-derives the program from the whole trace rather than patching the previous program.
  - It does not predict the user's next action.
- **Loop semantics**: a `foreach` runs from the demonstrated start index for as long as
  `collection[i]` exists. It re-resolves the item by index on every iteration, so going into a
  detail page and back works. `paginate` runs the body and clicks Next while it exists, up to
  50 pages. There is also a cap of 500 items per loop.
- **Translator (tool_3)**: one English template per statement kind, numbered hierarchically
  (2.1.1). Element paths become hoverable entities, e.g. "the **title** of this book". The
  paginate loop gets an extra closing line: "Click the next link if it exists; otherwise stop."
- **Matching (P2)**: a loop-relative entity is resolved against every instance of its enclosing
  loops on the *current* page. Hovering "title" highlights all 6 titles and shows the count.
- **Interpreter (tool_4)**: an async generator over the AST. **Step** calls `next()` once, and
  **Run all** drains it with a 60 ms delay per navigation so the user can follow along. A click
  waits for the iframe `load` event when the target is a link or a submit button.
- **Anomaly detector (tool_5)**, run after every step and on the growing table:
  - missing element: the element path does not resolve.
  - empty value: a scrape returns an empty string.
  - duplicate scraping: the same element on the same URL is scraped twice, or the script has two
    scrape statements with identical selectors in the same scope.
  - inconsistent format: values are grouped by category (currency, number, date, phone, …) and,
    for structured categories, by character shape (`$9.9` vs `a 9,9`). It warns when the dominant
    group holds at least 60% and other groups exist. Free-text columns are not checked.
  - "Show in trace" highlights the trace rows the statement was generalized from.

## Layout, styling and interaction

- Layout:
  - Top bar: the site switcher and the current script version.
  - Left: the browser pane (back button, address bar, mode toolbar, iframe).
  - Right: the Explanation panel, always visible, then tabs **Trace / Script / Debug**.
  - Bottom, full width: **Scraped data / Input data / Alerts**, plus the Run all and Stop buttons.
- Demonstration modes:
  - **Browse**: nothing is recorded.
  - **Scrape**: the click is intercepted and the element's text is recorded.
  - **Click**: the click is recorded and performed. The nearest link or button ancestor is taken
    as the target.
  - **Type**: clicking a text field opens a dialog to choose an input column and row (defaulting
    to the next unused row) or a literal.
  - Going Back or using the address bar while in a recording mode records `goBack` or `goto`.
  - The first recorded action automatically adds a `goto` to the current page.
  - Pressing Enter in the page is blocked while recording, so that form submission is always
    an explicit recorded click.
- Hover feedback: green dashed box with the element's label while demonstrating, a red flash on
  each scrape, orange boxes for explanation entities, and a blue box with a statement badge for
  the debugger and the run.
- Refinement (P4): every trace change made through the trace panel creates a new version. Those
  changes are undo/redo, delete, clear, and inline edits of the element path, the label/column
  name and the enter source. A yellow review banner then offers **Keep vN** or **Revert to vN-1**.
  Changed explanation lines are marked, and the previous explanation can be shown. Recording more
  actions (also how "add actions" works) updates the script directly without a review banner,
  because that is process 1.
- While a debug session or a run is active, the page is locked against recording, and the run
  and debug sessions cancel each other. Any new script version discards the old run results and
  alerts.
- Styling: plain CSS with a neutral grey UI and a blue accent. The script view uses its own
  regex-based syntax colouring.

## Known limitations

- Positional XPaths are brittle on real sites. Only one varying index per repetition is
  generalized. Undo removes a trace row but does not undo navigation in the page.
- Insertion in the middle of the trace is done by editing or deleting. New demonstrations always
  append.

## Did the design remind me of a published system?

Yes. Demonstration → synthesized web automation program → step-by-step natural-language
explanation with hover-to-highlight, a step-through debugger, and heuristic anomaly alerts, with
an "incremental PBD synthesizer" as the engine. That combination strongly resembles **MIWA**
("Mixed-Initiative Web Automation", Chen et al., UIST 2023). MIWA is built on the **WebRobot**
synthesizer (Dong et al., PLDI 2022), and the area is related to Rousillon/Helena (Chasins et al.).
I did not look anything up; this is from memory, and my memory of MIWA's details is limited.

Choices influenced by that knowledge rather than by the design:

- **Element-index generalization and loops**: XPath-style element paths, loops over sibling
  elements ("for each … on the page"), data-entry loops over input rows, and a pagination
  construct. This follows my recollection of WebRobot's DSL (selectors, ForEach over
  descendants, ForData over input data, a While loop for clicking Next). My DSL syntax and the
  anti-unification folding algorithm are my own, not WebRobot's speculative rewriting.
- **Explanation entities that refer to element paths**, and the wording "for each X, scrape the
  text of …". The design says hovering uses "the corresponding XPath"; the numbered, nested
  format of the explanation is my own guess at how such systems present it.
- **The four anomaly categories** come straight from the design. The decision to link alerts back
  to the trace rows a statement was generalized from was mine.
- **Same-origin iframe instead of an extension**, the demo websites, the review banner with
  Keep/Revert, the output table's row-shaping rule, and the visual design are not taken from
  MIWA. They are my own choices for a self-contained web app.
