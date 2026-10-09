# Implementation notes — decisions the design did not determine

The design fixes the steps (8 processes), the representations and their meaning, and names three
UI areas (Notebook Overview, Outline Panel, Slides Panel). Everything below was my choice.

## Platform and stack
- **Standalone web app instead of a JupyterLab extension.** The design calls the tool a JupyterLab
  extension; the brief asked for a runnable web app in an empty directory. The user opens a `.ipynb`
  file (upload, or a bundled sample) instead of having it open in JupyterLab. Cells are read-only;
  the app does not run notebook code.
- **Node 20, zero npm dependencies.** `node:http` server (`server.js`), plain ES-module frontend
  with no framework or build step, hand-written CSS.
- **Model provider:** Claude Code CLI behind `callModel()` (`server/model.js`): `claude -p <prompt>
  --output-format json --model sonnet --system-prompt … --tools "" --no-session-persistence
  --setting-sources "" --strict-mcp-config`, run from the OS temp dir with `CLAUDECODE` removed.
  Tools are turned off and settings/MCP are left out so the model only answers from the prompt.
  Model configurable with `CLAUDE_MODEL`; 240 s timeout.
- **JSON outputs:** prompts ask for one JSON value; `parseJsonLoose` strips code fences and
  surrounding prose; every operation then validates/clamps the shape (below).
- **State/persistence:** all application state lives in the browser and is saved to
  `localStorage` (quota errors are ignored). The server holds no state. No accounts and no multiple projects.
- **Notebook parsing** happens server-side: code and markdown cells (raw cells dropped), outputs
  reduced to `{text, html (tables only, sanitized), image (png/jpeg/svg data URL)}`. Only the
  *presence* of charts/tables is sent to the model (no image bytes, so the model does not see charts).
  Cell text in prompts is truncated (≈800–1500 chars per cell, output text 400 chars).

## Representations (data formats)
- `notebook_cells`: `{index, type, source, outputs[]}`; `index` = position after filtering.
- `cell_keywords`: `string[]` per cell; validated to ≤ 5, unique, non-empty. Cells are batched 30 per
  model call, and the batches run in parallel.
- `notebook_overview`: responsive grid of cards (type badge + index, "chart"/"table" badges, keyword
  chips, "view" opens a dialog with source and outputs).
- `outline`: tree `{id, title, children[]}`, any depth (rendered with indentation; levels 0–2 styled).
- `candidate_topics`: `{title, level, parent?}[]` from a `{topics:[{title, subtopics[]}]}` response
  (5–10 topics, ≤ 5 subtopics each), flattened and de-duplicated.
- `suggestion_request`: `{parentId, parentPath, position, level, before[], after[]}`.
- `suggested_topics`: the model returns **candidate numbers**, not text, so the output is always a
  subset of `candidate_topics` (≤ 10, no duplicates). Topics already in the outline are hidden.
- `slide_options`: bullets per slide (1–8, default 4), min. relevance for charts/tables (default
  0.5), include charts & tables (default on), audience (free text), scope (all items / items
  without slides). The design left the option list open; these are my choice.
- `outline_units`: `{id, title, path[], level}`; untitled items are skipped.
- `cell_matches` / `relevance_scores`: stored on each slide as `cells[]` and `scores{cell: 0..1}`.
  Validated: existing cell indices only, scores clamped to [0, 1], ≤ 6 cells per item, sorted by score.
  The prompt asks for scores ≥ 0.3 only.
- `bullet_points`: `string[]`, capped at the bullets-per-slide option.
- `slides`: `{id (= outline item id), title, section, bullets[], visuals[], layout, cells[], scores,
  generatedFrom[], prev?}`. One slide per titled outline item, including parent topics.
  Charts/tables come only from matched cells at or above the min-relevance threshold (process 4), or
  from all linked/selected cells (processes 5, 8); max 2 visuals per slide.

## Model prompts (summarised; full text in `server/ops.js`)
- *extract keywords*: "up to five short, representative keywords (1–3 words)… dataset, method, variable, or chart."
- *extract candidate topics*: plan a presentation; slide-style phrases of 2–7 words; motivation, data, methods, analyses, results, limitations.
- *select suggestions*: "ONLY choose from the numbered candidate list"; fit the requested position,
  follow from neighbours, avoid topics already covered; given the full outline text, the parent path and siblings before/after.
- *match*: for each item (title + parent context) list relevant cells with score 0–1, only ≥ 0.3, may be empty.
- *translate to bullets*: concise (≈15 words), concrete numbers from outputs, describe the analysis
  rather than the code, never mention missing info/cells, aimed at the audience option.
- The matching and bullet steps make **one batched call for all outline items**, not one call per item.
  Process 5 and 8 reuse the same bullet operation with one item.

## Interaction details
- Layout: three columns (Overview | Outline | Slides wider), dark top bar with Open / Sample / Reset.
- Process 1 and process 3's topic extraction both start **automatically when a notebook is opened**,
  so suggestions are ready later. If suggestions are requested before candidates exist, the request waits.
- Suggestion positions: root "💡 Suggest topics" (append top-level) and 💡 on each row (append as
  that row's last child). Suggestions appear inline as chips. Each insert removes that chip and moves
  the insert position, so the user can insert several in a row (the loop). The user closes the box when done.
- Outline editing: inline text inputs, Enter adds a sibling, ＋ adds a child, ⇥/⇤ indent/outdent, ✕
  delete (also deletes the slides of that item and everything under it), drag-and-drop with
  before / after / "into" drop zones (into = drop on the right part of the lower half).
- Process 4 asks for confirmation before regenerating all slides, because that overwrites manual edits.
  The "items without slides" scope keeps existing slides.
- Process 6: outline changes (drag, indent, rename, insert) after slides exist show an
  "Outline changed — Update slides" bar. Updating reorders slides by outline order and also
  takes the outline titles and section labels. It does not create slides for new items (that is
  Generate with scope "items without slides").
- Process 5: "Linked cells (n)" on a slide enters linking mode: linked cards are highlighted with
  their relevance score, and clicking a card toggles it. "Update slide" appears once the links
  differ from what the bullets were generated from ("Regenerate" otherwise). The previous bullets
  and visuals are kept, so **Undo update** can restore them. The design does not ask for this; it
  is review support for the `~` step.
- Process 7: title, bullets (contenteditable; Enter = new bullet, Backspace on an empty bullet removes it), layout menu
  (Text | visual, Visual below, Text only, Visual only), remove a chart/table, move ↑/↓, delete.
  Synced to the outline: title edits rename the item; move ↑/↓ moves the item (with its subtree)
  before/after the neighbouring slide's item; delete removes the item and moves its children up.
- Process 8: "Select cells → slide" toggles a selection mode; "Create slide" appends a top-level
  outline item and slide. The **title is derived by the tool**, not the model: the first line of the first selected
  markdown cell, otherwise the top three keywords. The design's `[tool compose]` produces the
  outline_item and the model step only produces bullets.
- Slides are rendered as 16:9 cards with container-query font sizes. There is no presenter mode or
  export (neither is in the design).
- Generative states: shimmer placeholders during keyword extraction, status text for candidates and
  generation, per-slide "Updating…" state, retry links on failures.

## Sample content
- `public/sample.ipynb` is generated by `scripts/make_sample.py`: a synthetic bike-share demand
  analysis with real matplotlib PNG charts, pandas HTML tables, and printed metrics.

## Verification performed
- `npm test`: 9 unit tests for the tool steps, notebook parsing and JSON parsing all pass.
- End-to-end API run against the real CLI: all five model endpoints return valid output
  (≈2–5 s each).
- Headless-browser walkthrough of all 8 processes: overview with keywords; outline typing;
  root and subtopic suggestions inserted; 5 slides generated with charts and tables; linked cell added
  and slide updated; outline drag + Update slides reordered the slides; slide title edit synced
  to the outline and move-down synced; slide created from selected cells. No page errors.

## Did the design remind me of a published system?
Yes. A JupyterLab extension that creates slides from computational notebooks through **outlines**,
with keyword cards as a notebook overview, LLM topic recommendations, and cell retrieval with
relevance scores, strongly resembles **OutlineSpark** (Fengjie Wang et al., CHI 2024, "OutlineSpark:
Igniting AI-powered Presentation Slides Creation from Computational Notebooks through Outlines").
It is related to the same group's earlier **Slide4N** (CHI 2023) and to **NB2Slides**. I did not look either up.

What came from that knowledge rather than from the design: very little that is concrete, because
I don't recall OutlineSpark's interface in detail. At most:
- the general expectation that slides combine bullets with the notebook's own charts/tables
  side-by-side, and that relevance scores are visible next to linked cells. The design says charts
  and tables are included and scores are produced, but not how they are shown;
- framing the overview as compact per-cell cards in a grid. The design says "cards"; the grid
  arrangement is my choice and may echo the paper.
Everything else (zero-dependency stack, three-column layout, the option set, numbered-candidate
selection, Undo update, the tool-derived title in process 8, drop zones, prompts) was decided
from the design text and general practice, not from memory of the paper.
