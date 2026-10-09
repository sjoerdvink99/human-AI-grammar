# NOTES — decisions the design did not determine

`design.json` contains only the eight process expressions. The goal, the descriptions, the
representation descriptions, the references and the images are all empty. Every item below was my choice.

## Interpretation of the system

- **Purpose**: I inferred from the identifiers (`notebook_cells`, `outline`, `slides`, `bullet_points`)
  that the system turns a computational notebook into presentation slides through an outline.
- **How the processes fit together**: they are all modes of one three-pane application that shares one state.
  - Process 1 runs automatically when a notebook is loaded.
  - Process 2 is the outline editor.
  - Process 3 is the "Topic suggestions" panel.
  - Process 4 is the "Generate slides" button.
  - Process 5 is editing which cells are linked to the active slide, followed by "Rewrite".
  - Process 6 is any outline edit made after slides exist.
  - Process 7 is any edit to a slide's title, bullets, order, or a slide deletion.
  - Process 8 is "Make slide from selection".
- **Loop in process 3**: the app returns to the outline state after a topic is inserted. The
  candidate list stays visible, and used topics are struck through so the next round does not suggest
  them again. The loop ends whenever the user stops clicking.
- **Process 4 recomputes the whole deck**: when slides already exist, the app asks for confirmation before replacing them.
- **Process 6 edge case**: an outline item added after the slides exist becomes an empty slide marked "needs text".
  Its "Find cells & write" button runs the process-4 `[model match]` and `[model translate]` steps for that one unit. The design has
  no explicit step for this case.
- **Process 8 adds to the existing outline and deck**: the design ends process 8 with `outline_item_1 + slide_1` but does not say
  where they go. I append them to the end of the outline and the end of the deck.
- **Process 5 versions**: `cell_matches_2`, `slides_2` and the other versioned states replace the earlier version in place.
  The design has no compare or revert step, so the app keeps no history.
- **`[model select]` and `[model match]` are not generative**: the server enforces this.
  - Suggested topics must be verbatim members of `candidate_topics`. Invented topics are dropped.
  - Matched cell ids must exist in the notebook. Relevance scores are clamped to the range 0–1, and each slide gets at most 4 cells.

## Data formats

- `notebook_cells`: `{id: "c1"…, index, type: markdown|code, source, outputs: [{kind: text|image|html, data, mime}]}`.
  The app parses these from nbformat 4. Stream, error, `execute_result` and `display_data` outputs are kept. Raw cells are dropped.
- `cell_keywords`: a map from cell id to a phrase of 1–4 words (truncated to at most 5 words).
- `notebook_overview`: an SVG with one row per cell, made by the `composeNotebookOverview` tool function.
  - A bar whose length grows with the square root of the cell's line count. Blue means code, grey means markdown.
  - A pink dot for a figure output and a purple square for a table output.
  - The cell's keyword.
  - A green relevance bar when the cell is linked to the active slide.
- `outline`: a tree `{id, title, children}` with a hidden root. The UI allows two levels: sections and sub-points.
- `suggestion_request`: `{positionId: "root" or a section id, focus: free text, count: 1–5}`.
- `slide_options`: `{style: concise|detailed, maxBullets: 1–8, audience}`.
- `outline_units`: `{unitId, outlineNodeId, title, path[]}`. Each **leaf** of the outline is one unit, so one slide.
- `cell_matches` + `relevance_scores`: stored together on each slide as `cellMatches: [{cellId, score}]`.
  A cell the user adds has `score: null`, which the UI shows as "added by you".
- `slides`: `{id, outlineNodeId, title, section, bullets[], cellMatches, figure, stale}`.
  - `figure` is the first image output among the slide's linked cells.
  - A slide is rendered as a 16:9 HTML card that the user can edit in place.
- `selected_cells`: an array of cell ids, kept in notebook order.

## Model prompts and the provider

- One function, `callModel({system, prompt})` in `server/llm.js`, makes every model call.
  - It spawns `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with the prompt on stdin
    and `CLAUDECODE` removed from the environment.
  - It reads the `result` field of the reply, pulls out the JSON value, and retries once on failure.
- There is one prompt per operation, in `server/operations.js`. Each prompt is built only from the representations in the state
  before its step:
  - keywords: from the cells.
  - candidate topics: from the cells and the outline.
  - topic selection: from the cells, the outline, the candidates and the request.
  - matching: from the cells, the outline and the units.
  - bullets: from the linked cells, plus the unit title and path and the slide options.
- **Image outputs never reach the model**: the CLI prompt is text only, so each figure is replaced with `[output: image/figure]`. Cell source and outputs are truncated to fit
  the prompt; the limits differ by operation.
- **Bullet prompt**: it tells the model not to invent numbers. Concise style means phrases of at most 12 words. Detailed style means sentences of at most 25 words.
- **Process 8 title**: the slide title comes from the same `[model translate]` call. When no title is supplied, the prompt also asks for one.
- **Batching and concurrency**: keywords and matching are one call each for the whole notebook. Bullets are one call per slide, with at most 4 calls at a time.

## Libraries and stack

- The backend is Node 20 with Express. That is the only runtime dependency.
- The frontend is plain HTML, CSS and ES modules with no framework and no build step.
  The tool functions are pure, and the browser and the `node:test` tests share them.
- State lives in the browser's `localStorage`. There is no database, no export to PPTX or PDF, and no undo.

## Layout, styling and interaction

- **Layout**: three columns, from left to right: Notebook (sticky overview above the cell list), Outline (with the topic and
  generation panels), Slides (a vertical deck).
- **Styling**: a light neutral theme with one blue accent. Green means linked to the active slide, yellow means selected.
- **Overview**: a plain click jumps to the cell. Shift-, ⌘- or Ctrl-click selects the cell for process 8. Each cell also has a checkbox.
- **Notebook rendering**:
  - Markdown goes through a small built-in renderer.
  - HTML outputs such as pandas tables are sanitized: scripts and `on*` attributes are removed.
  - Images are rendered inline.
- **Outline editing**: edit titles inline (Enter or blur commits). Use ↑ and ↓ to move an item, → to indent a section under the previous one, ← to outdent, ＋ to add a sub-point and ✕ to delete.
- **Slide editing**: the title and the bullet list are `contenteditable`, and blur commits the change, which runs process 7. Slides
  also have ↑, ↓ and ✕ controls.
- **Generative steps**: each one shows a spinner and a label in the status bar, and generation shows progress ("Writing slides 3/8"). Errors
  appear in the status bar. Every generated result can be redone: "↻ keywords", "Find topics again", "Rewrite from linked cells" and "Regenerate slides".
- **Sample content**: a bundled sample notebook (`samples/sales_analysis.ipynb`, a fictional analysis of online store sales with SVG charts).

## Verification

- `npm test`: all 9 unit tests of the tool steps pass.
- `npm run check`: every JS file passes the syntax check.
- **API test**: a script called every model endpoint through the real CLI and got valid, validated output.
- **Browser walkthrough**: a headless Playwright run went through processes 1 to 8 in the running app with no page errors.
  `docs/screenshot.png` comes from that run. Every transformation can be reached in the UI.

## Did the design remind me of a published system?

Yes. The design closely resembles **OutlineSpark** (Wang et al., CHI 2024: using outlines to create presentation slides from
computational notebooks with AI help). I also recognise its predecessor **Slide4N** (Wang et al., CHI 2023: creating
presentation slides from notebooks with human-AI collaboration). Related systems are NB2Slides and Notable. I recognised
the system from the identifiers and from the overall shape of the design:

- a notebook overview built from cell keywords
- an outline with topic suggestions
- slides generated from outline items through cell matching
- two-way sync between outline and slides
- a slide made directly from selected cells

I did not look anything up; this comes from memory, which may be imprecise.

Choices that came at least partly from that knowledge rather than from the design:

- **Process 6/7 as two-way sync**: the design only gives `[human modify]` → `[tool modify]` between `outline` and
  `slides`. I made them automatic two-way sync because I remember that as the point of OutlineSpark.
- **The overview**: a compact strip of all cells, labelled with keywords, as the place to navigate and select cells. The design only says
  "visual" and that the overview is composed from the keywords.
- **Showing linked cells when a slide is active**: highlighting the matched cells, with relevance, in the notebook and the overview, and
  letting the user add or remove cells and then regenerate. This reflects my memory of how these systems show
  links between slides and cells.
- **Process 8 as "select cells → one slide"**: I took this as the Slide4N-style direct path, and so added the new item to
  the outline as well as the deck.
- **Topic suggestions placed relative to a section**: making the request a record with a target section and a focus
  is a guess at how OutlineSpark scopes suggestions. The design says only that the request is an instruction record.

These parts came only from the design and from general practice, not from memory of those papers:

- the prompts
- the data formats
- the server-side validation
- one slide per outline leaf
- the layout and styling
- the sample notebook
