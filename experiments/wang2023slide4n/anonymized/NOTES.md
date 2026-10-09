# NOTES — decisions the design did not determine

`design.json` has an empty goal and empty descriptions. It also has no representation descriptions, no references, and no images. All identifiers are opaque (`r1` … `r23`). It fixes only the roles, media, actors, operations, collections, versions, and how the processes connect. Every point below is my choice.

## Domain interpretation (the largest decision)

- **r1 (artifact multimodal) is a Jupyter notebook**: code, markdown, and rich outputs that cannot be separated. **r19 (artifact visual) is a slide deck** generated from it. I inferred this from the shape of the design:
  - `formal*` + `language*` + `record*` extracted from one multimodal source fits code cells, markdown cells, and outputs.
  - A model explains `formal` snippets.
  - Categorical labels are assigned per item before a graph is composed and translated into a visual.
  - A gallery of `spatial` items fits layout templates.
  - A sync step when the source changes fits keeping slides consistent with the notebook.
- Meaning I gave to each identifier:
  - r2 = per-cell records, with variable definitions and uses
  - r3 = cell dependency graph (data flow plus "markdown describes code")
  - r4 = SVG view of that graph
  - r5 = `{cellIds}`
  - r6 = deck spec `{audience, purpose, slideCount, detail, tone}`
  - r7/r8/r9 = selected code, markdown, and outputs
  - r10 = markdown context for each code cell
  - r11 = notebook digest (title, headings, selected prose)
  - r12 = storyline (model_1)
  - r13 = slide text and speaker notes (model_2)
  - r14 = text for each slide
  - r15 = trimmed code for each slide
  - r16 = code explanations (model_3)
  - r17 = layout label for each slide, from {title, bullets, code, figure, code-figure}
  - r18 = deck → slide → element tree
  - r19 = positioned slide elements
  - r20 = selected text
  - r21 = layout templates (region boxes)
  - r22 = template id
  - r23 = custom slide

## Process wiring

- **Process 1** runs in the browser as soon as a notebook is loaded. Selection happens by clicking graph nodes or cell checkboxes. Shift-click also selects all upstream data dependencies. This is a convenience affordance for the same `[human select]` step.
- **Process 2** starts when the user presses "Generate slides". It runs on the server and streams one progress event per transformation. It can be run again; each run becomes a new deck version, and earlier versions stay available.
- **Process 3** is the deck editor. Selecting text with the mouse fills an inspector panel (r20), where the user can replace or remove that text. The user can also type directly in any element, move, resize, or delete elements, and edit speaker notes. Each edit creates a new deck version (r19_n). Undo, redo, and a version menu let the user go back.
- **Process 4** has no connection to the other processes, so it is a separate "Layout studio" tab. Picking a template creates a custom slide, which the user edits with the same editor. The design gives no step that merges r23 into r19, so custom slides stay separate in the UI. Only the HTML export appends them after the deck. This export choice is mine, not part of the design.
- **Process 5**: the user edits a cell's source in the notebook pane and clicks "Apply edit", producing r1_2. `syncDeck` then deterministically updates any code or figure elements derived from that cell, producing r19_3. Updated elements get a green "updated from notebook" badge. Explanations of changed code get an amber "review" badge, because the design has no model step to regenerate them. Other content is left as is, including the user's manual edits, and unchanged slides keep their object identity. Cells are not executed (the app has no kernel), so figures update only if the notebook JSON itself changes.
- The design carries r3 unchanged through process 5. I still recompute the dependency graph after a notebook edit, so the graph view and later generations reflect the new code. The selection r5 is kept.
- model_3's prompt does not use the deck spec r6, because r6 is no longer in the state before that step. Its prompt uses only r15, r9, and r14.

## Model prompts and validation

- One prompt per model role, in `src/process2.js`. Each has a system prompt that names the role and asks for JSON only.
  - **model_1 (storyline planner)**: input is spec, notebook digest, cell contexts, and code. Output is `{title, subtitle, sections:[{heading, goal, cellIds}]}`.
  - **model_2 (slide writer)**: input is spec, digest, storyline, per-section prose, and text outputs. Output is `{slides:[{heading, bullets, notes}]}`.
  - **model_3 (code explainer)**: input is snippets, slide headings, and text outputs. Output is `{explanations:[{slideId, text}]}`.
- Validation is enforced in code, not only stated in prompts:
  - Unknown cell ids are dropped.
  - Each selected code cell is placed in exactly one section. Missing cells are appended to the last section.
  - Section count is capped at slideCount − 1.
  - Bullet count is capped by detail level (brief 3, standard 4, detailed 6).
  - Field lengths are capped.
  - Each snippet gets exactly one explanation.
- `callModel` in `src/model.js` is the single provider boundary. It spawns `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed from the environment. It sends the prompt on stdin, has a 180 s timeout, and parses JSON from `result`, tolerating code fences and surrounding prose.
- Model calls do not stream token by token. The UI shows a step-level progress strip instead, with running steps pulsing and model steps outlined with a dashed border.

## Data formats

- Input is `.ipynb` (nbformat 4). Output priority per cell: png > jpeg > svg > html table > plain text. Errors and stdout are kept.
- Python def/use analysis is regex-based: imports, `def`, `class`, assignment targets, `for`/`with` targets. Strings and comments are stripped first. It is heuristic, not a real parser.
- Slides use a 960×540 canvas with absolutely positioned elements `{id, kind, content, sourceCellIds, x, y, w, h, updated, stale}`. Element kinds are heading, bullets, code, explanation, figure, and text.
- Code is trimmed for slides: comments and blank lines are dropped, and the snippet is capped at 14 lines.
- HTML table outputs are sanitized before rendering: scripts, iframes, and `on*` attributes are removed.

## Libraries, stack, persistence

- Node 20 with Express 4 is the only runtime dependency. The frontend is vanilla ES modules with no build step and no UI framework. Tests use `node:test`. A mock model (`MOCK_MODEL=1`) is used in the end-to-end test.
- Tool functions live in `public/lib/tools.js` and are shared between browser and server.
- State is stored in browser localStorage: notebook, selection, spec, up to 100 deck versions, and custom slides. There is no database.

## Layout and styling

- The workspace has two panes:
  - **Left**: the dependency graph above the editable cell list. Code cells are blue and markdown cells purple. Data edges are solid and "describes" edges dashed.
  - **Right**: the spec form, then the progress strip, then a deck area with a thumbnail rail, the slide stage, and an inspector (selected text, speaker notes, generated slide text r14, source cells linked to the notebook). A collapsible pipeline trace shows every intermediate representation.
- The slide style is a neutral, white, sans-serif theme with dark code blocks. Hovering an element shows a move handle (top-left), a resize handle (bottom-right), and a delete button (top-right).
- Keyboard: arrow keys move between slides, ⌘/Ctrl+Z undoes, ⌘/Ctrl+Shift+Z redoes, and ⌘/Ctrl+Enter applies a cell edit.
- The sample notebook (coffee shop sales analysis) and its SVG charts are invented content.

## Verification

- `npm test` passes 7 of 7 tests: the tool chain, the sync logic, and process 2 end to end with the mock model.
- One real run against the Claude CLI completed all 12 process-2 steps and produced a coherent 5-slide deck.
- A headless-Chromium walkthrough reached every process with no console errors:
  - P1: graph select and shift-select
  - P2: generate
  - P3: text selection, then replace, then drag
  - P5: cell edit, then an "updated" badge on the code element and a "stale" badge on its explanation
  - P4: template, then custom slide, then edit
- The walkthrough found two bugs, both now fixed: graph node rectangles were attached to the wrong SVG parent, and the thumbnail selector also matched bullet `<li>`s.

## Did the design remind me of a published system?

Yes. Once I read r1 as a computational notebook, the design strongly resembled the research line on **turning computational notebooks into presentation slides**. Specifically:
- **NB2Slides** (Zheng et al., CHI 2022): a template- and deep-learning-based generator with a dependency-aware cell view and slide/notebook linking.
- **Slide4N** (Wang et al., 2023): human-AI collaborative slide creation from notebooks.
- **Notable / "Notably"-style on-the-fly notebook-to-slides assistants**, more loosely.

I did not look anything up; this comes from memory, and I may be conflating details among these papers.

Choices that came from that background knowledge rather than from the design:
- The domain interpretation itself: notebook → slides, with r19 as a deck.
- Treating r3 as a variable-level **cell dependency graph**, and offering "shift-click to add upstream cells" (selecting cells together with their dependencies).
- Splitting the model roles into storyline/outline planning, slide text writing, and code explanation.
- Labeling slides with layout categories (title / bullets / code / figure / code-figure) before composing the deck.
- A gallery of layout templates (process 4).
- Keeping the deck linked to source cells, so that later notebook edits propagate to slides (process 5), with "source cells" links back into the notebook.

The specific prompts, schemas, validation rules, UI layout, styling, sample data, and versioning are my own and do not come from any of those systems.
