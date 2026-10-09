# NOTES: decisions the design did not determine

The design has five process expressions and nothing else: no goal, no descriptions, no representation
notes, no references, no images. Everything below is my choice.

## Interpretation
- **Domain.** From `notebook`, `cell_*`, `selected_code/markdown/outputs`, `slide`, `template_titles` I read
  the system as a Jupyter-notebook-to-slides tool. `notebook_1: artifact multimodal` = an `.ipynb` file
  (code, markdown, text/table/image outputs).
- **How the processes fit together.** One screen with three columns. Process 1 (overview + selection) is on the left,
  the notebook (selection and process 5 editing) is in the middle, and slide work (processes 2, 3, 4) is on the right. Generated
  and manual slides share one deck.
- **Process 5 → 2 connection** (`cell_selection_1`): a "Regenerate this slide" button reruns process 2 with
  the selection stored on that slide, and the result is added as a new version.

## Representations / data formats
- `cell_features`: defined names, used names, imports, calls, output kinds, line count, markdown headings.
  Extracted with regexes over Python source (no Python parser or kernel).
- `cell_relevance`: a def→use data-dependency graph (the last earlier cell defining a used name), plus
  "describes" edges from a markdown cell to the next code cell.
- `notebook_overview`: an SVG strip, one row per cell. Bar length is proportional to line count, colour shows cell type,
  and markers show figure/table outputs. Dependency arcs run on the left and highlight on hover.
- `cell_selection`: `{cellIds}` in notebook order. Click toggles, shift-click selects a range, in either the
  overview or the notebook gutter. Hovering shows related cells to help selection (this adds no step).
- `slide_settings`: audience (technical/general/executive), max bullets (1–8), words per bullet (5–30),
  include outputs, include code snippet, theme (light/dark/academic).
- `template_titles`: 13 regex rules (e.g. `read_csv` → "Loading the Data", `.fit(` → "Training the Model").
- `markdown_title`: the first heading in the selected markdown, otherwise the first sentence (≤10 words).
- `title_candidates`: the order is gnn, t5, markdown, templates. Duplicates are merged case-insensitively and keep all
  their sources, which the chips show.
- `code_groups`: connected components of the data-dependency graph restricted to the selected code cells.
- `cell_groups` (label categorical): fixed set {setup, analysis, result}, assigned by rules (figure/table
  output or metric/print calls → result; imports/reading/cleaning → setup; else analysis).
- `narrative_backbone`: a tree slide → sections (in setup/analysis/result order) → bullets + outputs.
- `slide` (visual): a JSON slide model with absolutely positioned elements (percent coordinates), where each element
  records its source cell ids. It renders as a 16:9 HTML canvas. Layout: title on top, bullets on the left, up to two
  outputs on the right (images before tables before text), and an optional code snippet (≤12 lines) under the bullets.
- `slide_templates` (spatial): five layouts defined as named regions with x/y/w/h, shown as SVG wireframes.
- Versions: every edit appends a slide version (capped at 60). Users can view any earlier version read-only and
  restore it. Notebook versions are kept too (the last 5 are persisted).

## Model steps (all through `callModel()` in `server/model.ts`)
- Provider: `claude -p <prompt> --output-format json --json-schema <schema> --system-prompt <…> --tools ""
  --model <alias>`, with `CLAUDECODE` removed from the environment, reading `structured_output`.
- **model_1 ("gnn_title")**: the design's name suggests a graph neural network. I have no GNN, so I used an
  LLM prompt that receives the code *and the data-flow edges between the selected cells* and asks for a title
  summarising the chain. Model alias: `sonnet`.
- **model_2 ("t5_title")**: the name suggests a seq2seq code summariser. I imitated it with a terse
  `summarize: <code>` prompt and a smaller model (`haiku`) that returns a 2–6 word noun phrase.
- **model_3 (bullets)**: receives the code groups and short descriptions of their outputs, plus the settings, and returns
  `{bullets:[{groupId,text}]}`. `validateBullets()` enforces max bullets, words per bullet, valid group ids, and
  strips markdown and trailing periods, regardless of what the prompt achieved.
- Titles are validated (non-empty, single line, ≤10 words).
- model_1 and model_2 run in parallel because neither needs the other's output (the design lists them in sequence).
- Generative handling: a step-by-step progress list (actor and `~` shown), an error banner, a "Regenerate" action,
  and human review through title chips and direct editing. A collapsible "How this slide was generated" panel
  shows every intermediate representation.

## Process 5 ([tool modify])
- Users can edit cell sources and text outputs, and remove outputs. Edits are buffered and committed with
  "Apply notebook edits", which creates `notebook_2`. The notebook is not executed.
- Sync is deterministic. Code-snippet and output elements whose source cells changed are refreshed from
  `notebook_2`. Model-written bullets whose source cells changed are not rewritten (a tool cannot rewrite them). Instead they
  are flagged "outdated" so the user can edit them or regenerate. The change summary appears in a toast.

## Libraries / stack / styling
- Vite + React 19 + TypeScript, plain CSS (no UI kit), Express 5 + tsx for the server, Vitest for tests.
- No database. State is kept in `localStorage` and falls back to memory when the quota is exceeded.
- Table outputs are sanitised to table markup only. SVG outputs are converted to base64 images.
- No export to PPTX/PDF (not in the design).
- A synthetic sample notebook (telecom churn) is generated by `scripts/make-sample.mjs`.

## Verification
- `npm run typecheck`, `npm test` (7 tests over processes 1, 2, 4 and 5 with a fake model), `npm run build`: all pass.
- A real-model run of process 2 on the sample (three CLI calls, about 4–5 s each) produced valid titles and bullets.
- `scripts/ui-walkthrough.cjs` (Playwright) ran every process in the built app: select cells → specify →
  generate → pick a title → drag and edit → edit the notebook and apply (bullets flagged outdated, new slide version) →
  template slide → insert a notebook output. All transformations are reachable.

## Did the design remind me of a published system?
Yes. The combination of a notebook overview with cell dependencies, slide generation from selected cells,
title candidates from a GNN and a T5 model alongside template and markdown titles, bullet points from code,
and manual slide templates strongly reminded me of **Slide4N** (Wang et al., CHI 2023, a human–AI
collaborative tool for creating slides from computational notebooks). It also reminded me of the related **NB2Slides**
(Zheng et al.). I did not look either up. What came from that recollection rather than from the design:
- reading the system as notebook → slides at all, and treating `gnn_title` / `t5_title` as "a structure-aware
  code summariser" vs. "a seq2seq code summariser", which shaped the model_1 prompt (it includes the data-flow graph)
  and the model_2 prompt (`summarize:` prefix, smaller model);
- taking `cell_relevance` to be a data-dependency graph between cells and showing it as an overview beside the notebook;
- the idea that slides stay linked to their source cells and update when the notebook changes (process 5).
The specific heuristics, layouts, label set, settings fields, prompts and UI details are my own and are not
taken from those papers.
