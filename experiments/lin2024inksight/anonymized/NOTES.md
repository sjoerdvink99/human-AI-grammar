# NOTES — decisions the design did not determine

The design gave six expressions and nothing else: no name beyond "System X", no goal, no
description of the system or of any process, no descriptions of representations, no references,
no images. Almost everything about *what the system is for* was therefore my decision.

## Domain interpretation

| Design element | My reading |
|---|---|
| r1 artifact visual + r2 artifact record | A line chart (r1) rendered from a chart spec plus its data (r2). I picked charts because a record that yields a *tabular* selection (r5) from a *spatial* selection on a visual (r3) fits a chart backed by a dataset well. |
| r3 selection spatial | A brush rectangle on the chart, stored in data coordinates. A click (drag < 4 px) gives a zero-width brush at one x. |
| r4 label categorical (tool_1 assign) | Kind of selection: `point` (≤ 1 distinct x), `span` (covers ~ the full y-range), `box` (constrained in y too). |
| r5 selection tabular (tool_1 select) | The data rows the brush covers. r4 decides how: nearest x for point, x-range for span, x- and y-range for box. Shown as a table. |
| r6 selection categorical* (tool_2 select) | Kinds of fact that apply to the rows: value, extreme, trend, change, comparison, outlier, chosen by heuristics (number of points, number of series, residual outliers). |
| r7 record* (tool_2 extract) | Computed facts (`Fact`: type, series, range, values, anchor point). At most 6, interleaved across fact types. |
| r8 language* (tool_3 translate) | One template sentence per fact. |
| r9 language (model modify~) | One fluent caption written by the model from the template sentences. |
| r10 selection spatial* + r11 record* (tool_4 compose) | The caption split into chart annotations (r11), each anchored at a chart position (r10). |
| r12 record* (tool_2 expand) | Related segments: the same x-range in other series, windows of the same length with the most similar shape (z-normalised correlation ≥ 0.6), the window with the largest change elsewhere, and the global maximum. At most 5. |
| r13/r14/r15/r16 | Fact per segment → template sentence → model-rewritten short annotation → suggestion record (text + range + anchor). |
| r17 / r16_2 | Checking suggestions selects them (they are then previewed on the chart as dashed bands and ghost labels) and makes their text editable. |
| r18 / r19 | Checking annotations and pressing "Add to story" composes a story graph. Nodes are annotations; selected annotations are chained in the order they were ticked. |
| r19_2 | The story graph can be edited: drag nodes, draw links, relabel nodes and links, delete them. Each committed change is a new version, and Undo goes back one. |
| r20 / r11_2 + r10_2 | Clicking an annotation (on the chart or in the list) selects it. Its text can then be edited in a side panel. Dragging the dot moves its anchor (r10), and dragging the label moves the label. |

## Carrying anchors through language steps

The design says the model sees only r3 + r8, and tool_4 composes from r3 + r9 alone. tool_4
therefore cannot look up the facts (r7) to anchor sentences. My answer: each template sentence
ends with an opaque tag `⟦f3:trend@x,y,series;x0,x1⟧`. The model must copy every tag unchanged.
tool_4 parses the tags back into anchors, and sentences without a tag are anchored at the centre
of r3. The server checks that the set of tags the model returns matches the input exactly, retries
once, and otherwise falls back to the unmodified template sentences. Process 2 uses the same
mechanism, so composeSuggestions needs only r15.

## Process triggers and connections

- Process 1 starts when a brush is released. Each brush is a new "insight": captions and
  annotations from successive brushes accumulate, and a new brush does not replace earlier ones.
- Process 2 has no description, so it runs from a button ("Suggest related annotations"). The
  button is enabled once a selection has rows. A new brush clears the suggestions.
- Processes 3–6 run on demand from the UI.
- The `~` handling:
  - a spinner while the model runs, and the chart brush is disabled meanwhile
  - "Regenerate" re-runs process 1 for the same brush and replaces that insight's annotations
  - "Discard" removes an insight and its annotations
  - the caption keeps all its versions (r9_1, r9_2, …) in a version menu
- Suggestions (r16) are not converted into annotations, because no step in the design does that.
  They stay editable previews.

## Model prompts (server/model.ts)

- Shared rule: "Each input sentence ends with a tag … Copy every tag verbatim … Use only the
  numbers in the sentences; do not add facts that are not given."
- Caption (process 1):
  - system prompt: "You write concise, accurate chart annotations …" plus the tag rule, and "reply
    with the caption only"
  - user prompt: a description of the selected region from r3, then the numbered sentences,
    asking for exactly one sentence per fact so the result reads as one paragraph
- Suggestions (process 2):
  - system prompt: short annotations of at most 20 words each, returned as a JSON array of strings
  - the output is checked for length, matching tags and non-empty text, and retried once
- Provider: `claude -p <prompt> --output-format json --system-prompt <system> --tools ""`, with
  `CLAUDECODE` removed from the environment and stdin ignored. Results are read from the JSON
  `result` field. There is a 180 s timeout.
- An `echo` provider exists for tests. The provider is swapped in one place: `callModel()` /
  `MODEL_PROVIDER`.

## Stack, data, layout, styling

- Libraries and stack:
  - Vite + React 18 + TypeScript frontend, and Express 5 run with tsx
  - d3-scale/d3-shape for the hand-drawn SVG chart
  - @xyflow/react v12 for the story graph. I pinned v12 because v13 changed its change-set API.
  - Vitest for tests
- Placement of logic: the deterministic tools live in `shared/tools.ts` and run in the browser.
  Only model calls go to the server.
- Data formats: the chart spec is `{title, xField, yField, seriesField, xType, rows}`.
  - Temporal x values are converted to epoch milliseconds.
  - There are three bundled synthetic datasets (temperatures, share prices, website visits). Each
    has planted events: a cold snap, a heat wave, a crash, a launch spike.
  - CSV upload has x/y/series field pickers.
- Persistence: localStorage (spec, insights, anchors, annotations, story versions). Switching
  dataset resets everything.
- Layout:
  - header with the dataset picker and CSV upload
  - left column: the chart card, with the story graph card below it
  - right sidebar, top to bottom: annotation editor (when one is selected), "Selection" trace,
    Caption, Related parts, Annotations list
- The Selection trace makes every tool step visible: it shows r4 as a chip, r5 as a table, r6 as
  chips, and r8 as a collapsible list.
- Chart styling:
  - neutral light theme, with a blue accent and a six-colour series palette
  - annotations drawn as cream callout boxes with a connector line to a coloured anchor dot
  - suggestions drawn as orange dashed bands and ghost labels
- Label layout: labels the user hasn't dragged are pushed apart vertically to avoid overlapping.
  Labels the user has dragged stay where they were put.
- Number and date formatting: 0–2 decimals depending on magnitude. Dates show as "Mon YYYY" for
  the first of the month and "Mon D, YYYY" otherwise.

## Verification done

- `tsc --noEmit` is clean, `vite build` succeeds, and 8 vitest tests pass.
- A headless Chromium run against the production build with the real Claude CLI exercised every
  process:
  - brush → caption → 6 anchored annotations
  - "Suggest related" → 4 suggestions; ticked one and edited it
  - ticked 3 annotations → story with 3 nodes and 2 links
  - edited an annotation's text
  - edited the caption
- There were no console errors. A model call took about 6 s.
- Dragging anchors and labels, and editing the story graph by hand (connect, relabel, delete),
  were implemented but not exercised by the automated run.

## Did the design remind me of a published system?

Yes. Brush a chart region → classify it → select rows → choose fact types → compute facts →
template sentences → LLM rewrite → anchored annotations, plus "expand" to related parts and a
story graph. Together these strongly suggest research on **automatic chart annotation and data
storytelling**. It does not clearly match one system I can name with certainty.
- The fact-type taxonomy and the arrangement of facts into a story structure resemble **Calliope**
  (Shi et al., automatic data story generation) and **DataShot** (Wang et al., fact sheets).
- Anchoring generated text to chart positions resembles **Contextifier** (Hullman et al.,
  annotated stock charts).
- Newer LLM-based tools that annotate a user-selected chart region probably exist, and the design
  may be one of them. I did not try to identify or look up a specific paper.

Choices that came from that background knowledge rather than from the design:

- reading r1/r2 as a *chart* and its spec/data at all
- the fact-type vocabulary (value, extreme, trend, change, comparison, outlier). It echoes the
  data-fact taxonomies used by Calliope/DataShot.
- reading r4 as a selection-kind label and r6 as a set of fact types
- reading r19 as a *story* graph of annotations, with sequential links
- template-then-rewrite for language generation. This is the common NLG pattern in that
  literature, and the design's translate → modify ordering points the same way.

Everything else was my own default: the tag mechanism, the segment-expansion heuristics, the
layout, the libraries, the prompts and the persistence.
