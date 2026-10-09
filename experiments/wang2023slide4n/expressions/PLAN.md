# PLAN — System X (notebook → presentation slides)

The design has no goal, description, representation notes, references or images. From the identifiers
(notebook, cells, outputs, slides, templates, titles), I read it as a tool that turns selected cells of a
computational notebook (Jupyter `.ipynb`) into presentation slides. Users can also build slides by hand
from templates and keep slides in sync when the notebook changes.

## Stack (default taken, not confirmed by the user, as instructed)
- Frontend: Vite + React + TypeScript, plain CSS, no UI library.
- Backend: Node + Express (TypeScript, run with `tsx`), used only for model steps.
- Model provider: the local Claude Code CLI (`claude -p --output-format json --json-schema …`), started
  with `CLAUDECODE` removed from the environment, behind one function `callModel()` in `server/model.ts`.
- Persistence: browser `localStorage` (notebook, deck, versions). No database.
- Tests: Vitest for deterministic tool steps.

## Representations

| id | type | contents | file |
|---|---|---|---|
| notebook | `Notebook` | parsed .ipynb: cells {id, type code/markdown, source, outputs (text / image png / html table / error)}; versioned (`notebook_1` → `notebook_2`) | `src/types.ts`, `src/pipeline/notebook.ts` |
| cell_features | `CellFeatures[]` | per cell: defined names, used names, imports, function calls, output kinds, line count, markdown headings | `src/pipeline/process1.ts` |
| cell_relevance | `CellRelevance` (graph) | nodes = cells, edges = def→use data dependencies (with variable names), plus markdown→next-code “describes” edges | `src/pipeline/process1.ts` |
| notebook_overview | SVG view | a vertical node strip of cells with dependency arcs, coloured by type | `src/components/NotebookOverview.tsx` |
| cell_selection | `CellSelection` | `{cellIds: string[]}` | `src/types.ts` |
| slide_settings | `SlideSettings` | audience, max bullets, bullet length, include code, include outputs, theme | `src/components/SlideSettingsForm.tsx` |
| selected_code / selected_markdown / selected_outputs | `SelectedCode[]`, `SelectedMarkdown[]`, `SelectedOutput[]` | the selected cells split by kind, each keeping its source cell id | `src/pipeline/process2.ts` |
| template_titles | `string[]` | titles from a rule library matched against code (e.g. `read_csv` → “Loading the Data”) | `src/pipeline/titleTemplates.ts` |
| markdown_title | `string` | first heading or first sentence of the selected markdown | `src/pipeline/process2.ts` |
| gnn_title | `string` | model_1: structure-aware title from code plus the dependency graph | `server/prompts.ts` |
| t5_title | `string` | model_2: plain code-summarisation title (a smaller model) | `server/prompts.ts` |
| title_candidates | `TitleCandidate[]` | deduplicated titles, each tagged with its source | `src/pipeline/process2.ts` |
| code_groups | `CodeGroup[]` | selected code cells grouped by connected components of cell_relevance restricted to the selection | `src/pipeline/process2.ts` |
| bullet_points | `Bullet[]` | model_3: bullets per code group (≤ maxBullets, ≤ maxWords), validated | `server/prompts.ts` |
| cell_groups | `CellGroup[]` | narrative label per group ∈ {setup, analysis, result} (fixed set) | `src/pipeline/process2.ts` |
| narrative_backbone | `NarrativeNode` tree | slide → sections (ordered by label) → bullets + outputs | `src/pipeline/process2.ts` |
| slide | `Slide` (visual) | 16:9 slide: title + positioned elements (text, bullets, image, table, code) with source cell ids; versions kept | `src/types.ts`, `src/components/SlideCanvas.tsx` |
| title_choice | `string` | the title the user picked | `src/App.tsx` |
| slide_templates | `SlideTemplate[]` (spatial) | layouts given as named regions with x/y/w/h | `src/pipeline/templates.ts` |
| template_choice | template id | | `src/components/TemplateGallery.tsx` |
| manual_slide | `Slide` | slide built from a template | |

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | tool extract | `extractCellFeatures()` in `src/pipeline/process1.ts` |
| 1 | tool match | `matchCellRelevance()` in `src/pipeline/process1.ts` |
| 1 | tool translate | `<NotebookOverview>` (SVG) |
| 1 | human select | clicking or shift-clicking cells in the overview or the notebook view → `cellSelection` |
| 2 | human specify | `<SlideSettingsForm>` |
| 2 | tool extract | `extractSelected()` |
| 2 | tool match | `matchTemplateTitles()` |
| 2 | tool extract | `extractMarkdownTitle()` |
| 2 | model_1 generate~ | `POST /api/gnn-title` → `generateGnnTitle()` |
| 2 | model_2 generate~ | `POST /api/t5-title` → `generateT5Title()` |
| 2 | tool compose | `composeTitleCandidates()` |
| 2 | tool compose | `composeCodeGroups()` |
| 2 | model_3 generate~ | `POST /api/bullets` → `generateBullets()` |
| 2 | tool assign | `assignCellGroups()` |
| 2 | tool compose | `composeNarrativeBackbone()` |
| 2 | tool translate | `translateToSlide()` |
| 3 | human select | title candidate chips under the slide |
| 3 | human modify | direct editing on the slide canvas (drag, resize, inline text edit, delete) → new slide version |
| 4 | human select | `<TemplateGallery>` |
| 4 | tool translate | `slideFromTemplate()` |
| 4 | human modify | the same canvas editor |
| 5 | human modify | editing cell source/output text in the notebook view → `notebook_2` |
| 5 | tool modify | `syncSlideWithNotebook()`: updates code and output elements that came from changed cells and flags bullets from changed code as stale |

Process 2 can be run again from process 5 using the same `cell_selection` (“Regenerate from selection”).

## Open choices and defaults
- Model calls are independent, so model_1 and model_2 run in parallel. model_1 = sonnet and model_2 = haiku
  (different configurations); model_3 = sonnet.
- Deck: a list of slides (generated and manual) in a left-hand panel; each slide keeps its version history.
- No notebook execution. Outputs come from the uploaded `.ipynb`. A sample notebook ships with the app.
- No export step (not in the design). The deck can be printed through the browser print dialog only.
