# NOTES — decisions the design did not determine

The design gives only six expressions: no name beyond "System X", no goal, no descriptions, no
representation contents, no references, no images. So almost everything about *meaning* was decided here.
What the design did fix: the identifiers and their roles/media, the order of steps, which actor does each
step, which representations are present together, the loop in process 1, and that processes 2–6 continue
from process 1's outputs.

## Interpretation of the representations

| id | design type | what I made it |
|---|---|---|
| r1 | instruction tabular | the dataset to annotate (CSV rows; one column holds the text) |
| r2 | instruction categorical | model choice: haiku / sonnet / opus (passed as `--model`) |
| r3 | instruction record | codebook: task description, text column, optional reference column, labels with definitions |
| r4* | instruction language* | one prompt per dataset row |
| r5 | artifact tabular | per-row prediction: label, confidence 0–1, rationale (+ text and reference carried along) |
| r6 | label tabular | per-row confidence band (high ≥ 0.8, low < 0.5) and agreement with reference (agree / disagree / no reference / failed) |
| r7 | artifact visual | horizontal bar chart of predicted labels, stacked by agreement |
| r8 | artifact visual | top-15 term frequency bar chart (document frequency) for one label |
| r9 | artifact visual | 2D scatter "text map" (TF-IDF → PCA), coloured by label |
| r10 | instruction categorical | which label the term chart shows ("all labels" allowed) |
| r11 | selection language | terms the user clicks in r8 to exclude (shown as removable chips) |
| r12 | instruction spatial | brushed rectangle on the map → zoom; "reset zoom" link |
| r13 | instruction record | filter: labels, agreement values, confidence range |
| r14 | artifact tabular | rows of r5 passing the filter |
| r15 | instruction language | free-text search query (all whitespace-separated terms must appear; text, label or rationale; case-insensitive) |
| r16 | selection tabular | set of matching row ids |
| r17 | instruction categorical | export kind: annotated table / per-label summary / disagreements only |
| r18 | artifact tabular | composed export table, previewed (8 rows) and downloadable as CSV |

`tool_1` is one shared deterministic module (`shared/tool1.ts`) that does every compose/translate/modify/select/match
step; `tool_2` is a separate module (`shared/tool2.ts`) for the assign step, matching the design's two tool instances.

## Process-level decisions
- **Process 1 loop**: the human modifies r1/r2/r3 in place (editable grid cells, add/remove rows, model buttons,
  editable codebook) and presses "Run again". Every round is kept and selectable in a "Round" menu in the header
  (shows model, time, % agreement), so rounds can be compared. Switching round resets filter/zoom/term label.
- **Process 2** works on the currently filtered rows; r11 exclusions persist across label changes and rounds.
- **Process 3** zoom is reset when the filter changes, because process 4 re-translates r9 from r14 (the projection
  is recomputed on the filtered rows, as the design has r9_3 produced from r14).
- **Process 4** filters feed all three charts and the predictions table; export (process 6) deliberately uses the
  full r5 + r6, since the design's process 6 starts from r5, not r14.
- **Process 5** matches against full r5 and highlights in whatever the charts show: dark inner bars in r7/r8,
  enlarged outlined points with others faded in r9, highlighted and sorted-first rows in the table.
- Processes 2–6 are not separate pages: they are panels of one analysis view, always available after a run.
- Added (not in the design, purely presentational): a predictions table showing r5 + r6, and a hover read-out on map points.

## Model step
- Provider: local Claude Code CLI, `claude -p <prompt> --output-format json --model <r2> --tools "" --no-session-persistence --system-prompt … --json-schema …`,
  spawned with `CLAUDECODE` removed from the environment and cwd set to the OS temp dir. One function: `callModel()` in `server/model.ts`.
- Structured output via `--json-schema` with the label as an `enum` of codebook labels; falls back to parsing JSON from `result`.
- Validation in code (`validatePrediction`): label must be a codebook label (case-insensitive repair), confidence clamped to [0, 1].
  One retry on failure; rows still failing are kept with label "(failed)" and agreement "failed", and the UI reports the count.
- System prompt: "You are a careful annotator… Use only the labels listed. Calibrate confidence honestly…".
- User prompt (per row): task, label list with definitions, the text in triple quotes, request for label/confidence/rationale.
- Concurrency 4 rows at a time; 120 s timeout per call; max 300 rows per run; default model haiku (fastest).
- Progress: server job + client polling every 800 ms with a progress bar (no streaming of partial results).

## Stack, data formats, styling
- Vite + React 19 + TypeScript; D3 only for scales and the brush (SVG rendered by React); PapaParse for CSV;
  Express API run with `tsx`; Vitest for tests. No database — server jobs and client rounds are in memory.
- CSV upload: header row required; text column guessed by name (text/review/comment…) or longest average length;
  reference column guessed by name (label/gold/reference/category/class).
- Tokenisation for terms/map: lowercase alphabetic tokens > 2 chars, small English stopword list, possessive `'s` stripped.
- PCA via deterministic power iteration (fixed seed vectors) so the same rows give the same map.
- Layout: header with round picker; 400 px left setup column (r1, r2, r3, run button); right analysis area with
  filter + search row, three charts in a row, predictions table, export panel. Responsive down to one column.
- Colours: Tableau-10-like palette for labels; green/red/grey/black for agree/disagree/no reference/failed; black for search matches.
- Small grey `rN` tags next to each panel title make the design identifiers traceable in the UI.
- Sample data: 24 invented product reviews with reference sentiment labels and a 4-label sentiment codebook, loaded at start.

## Verification
- `npm run typecheck`, `npm test` (10 tests) and `npm run build` pass.
- End-to-end walkthrough in headless Chromium against the real CLI: ran 24 rows (process 1), changed term-chart label and
  excluded a term (2), brushed the map to zoom (3), filtered to disagreements (4), searched "battery" (5), switched export
  to per-label summary (6), and ran a second round (loop) — no console errors. All transformations are reachable.

## Did the design remind me of a published system?
Not of one specific system I can name with confidence. With no names or descriptions, the shape —
a table plus a categorical choice plus a configuration record composed into many prompts, a model predicting
a table of outputs, a tool assigning labels, and three coordinated views with filter, search, and export — reminded me
generally of two families: (a) LLM-assisted data annotation / qualitative-coding tools, and (b) LLM auditing tools in
which a table of variable values is crossed with a prompt template to probe model behaviour across many prompts.
I chose (a). Choices that came from that general background knowledge rather than from the design:
- the annotation/codebook framing itself, label definitions, and comparing predictions with an optional reference column (r6 agreement);
- confidence + rationale as model outputs and confidence bands;
- the specific three views — label distribution, top-terms bars, and a TF-IDF/PCA "text map" scatter — which are
  conventional in text visual analytics (the design only says three visual artifacts, one with a categorical + language
  selection interaction and one with a spatial interaction);
- export as annotated table / per-label summary / disagreements.
