# PLAN — System X (notebook → slides)

The design has no references and no images. The repository is empty except for `design.json`.

## Stack (recommended default, taken without waiting)
- **Backend**: Node 20 + Express, TypeScript run with `tsx`. It runs the deterministic `tool` pipeline and all model calls.
- **Frontend**: React 18 + Vite + TypeScript. Uses `highlight.js` for code. There is no other UI library.
- **Model provider**: `server/model.ts › callModel()` is the only function that talks to a model. It spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment. Each model role (model_1, model_2, model_3) has its own system prompt and model alias, which can be overridden with env vars.
- **Persistence**: browser `localStorage` (notebook + deck). Notebooks come from uploading a `.ipynb` file, or from a bundled sample notebook.
- **No JupyterLab/kernel**: the app is a standalone web app that emulates the notebook side panel. Code cells can be edited inline, and a notebook can be re-loaded from disk (cells are matched by id). There is no code execution.

## Representations
| id | type (TS) | contents | file |
|---|---|---|---|
| notebook | `Notebook` {cells: Cell[]} | code/markdown cells with outputs | `shared/types.ts`, `client/src/App.tsx` state |
| cell_features | `CellFeatures[]` | defined / used identifiers, imports, calls per cell | `server/tools/features.ts` |
| cell_relevance | `CellRelevance` {nodes, edges(weight, identifiers)} | def-use dependency graph | `server/tools/relevance.ts` |
| notebook_overview | SVG component | cell strip + dependency arcs + relevance heat | `client/src/components/NotebookOverview.tsx` |
| cell_selection | `CellSelection` {cellIds} | chosen cells | App state |
| slide_settings | `SlideSettings` {topic, mergeCells, detail} | form | `client/src/components/SettingsForm.tsx` |
| selected_code / markdown / outputs | `string[]` / `string[]` / `CellOutputRecord[]` | extracted from selection | `server/pipeline/generate.ts` |
| template_titles | `string[]` | pattern-matched templates | `server/tools/templates.ts` |
| markdown_title | `string` | first heading / sentence in selected markdown | `server/pipeline/generate.ts` |
| gnn_title | `string` | model_1 (code-documentation role) | `server/pipeline/models.ts` |
| t5_title | `string` | model_2 (text-to-text title role) | `server/pipeline/models.ts` |
| title_candidates | `TitleCandidate[]` {text, source} | deduplicated union | `server/pipeline/generate.ts` |
| code_groups | `CodeGroup[]` {cellIds, code, bulletBudget} | clusters of selected cells | `server/tools/grouping.ts` |
| bullet_points | `BulletGroup[]` | model_3 bullets per group | `server/pipeline/models.ts` |
| cell_groups | `CellGroupLabel[]` | slide-part label per bullet/output | `server/tools/layout.ts` |
| narrative_backbone | `NarrativeBackbone` {nodes, edges} | ordered story graph | `server/tools/layout.ts` |
| slide | `Slide` {elements with x,y,w,h, links} | rendered 16:9 slide | `server/tools/layout.ts`, `client/src/components/SlideEditor.tsx` |
| title_choice | string | the chosen candidate | `client/src/components/TitleChooser.tsx` |
| slide_templates | `SlideTemplate[]` (5 spatial layouts) | region boxes | `shared/templates.ts` |
| template_choice | template id | gallery pick | `client/src/components/TemplateGallery.tsx` |
| manual_slide | `Slide` (kind = manual) | from template | `shared/templates.ts` |

## Transformations
| process | step | implementation |
|---|---|---|
| 1 | tool extract | `extractCellFeatures()` server/tools/features.ts (POST /api/analyze) |
| 1 | tool match | `computeCellRelevance()` server/tools/relevance.ts |
| 1 | tool translate | `<NotebookOverview>` (graph → SVG) |
| 1 | human select | click cells in overview or notebook |
| 2 | human specify | `<SettingsForm>` |
| 2 | tool extract | `extractSelection()` |
| 2 | tool match | `matchTemplateTitles()` |
| 2 | tool extract | `extractMarkdownTitle()` |
| 2 | model_1 generate~ | `generateGnnTitle()` |
| 2 | model_2 generate~ | `generateT5Title()` |
| 2 | tool compose | `composeTitleCandidates()` |
| 2 | tool compose | `composeCodeGroups()` |
| 2 | model_3 generate~ | `generateBulletPoints()` |
| 2 | tool assign | `assignCellGroups()` |
| 2 | tool compose | `composeNarrativeBackbone()` |
| 2 | tool translate | `renderSlide()` |
| 3 | human select | `<TitleChooser>` |
| 3 | human modify | `<SlideEditor>`: drag, resize, edit text, add or remove bullets, outputs and tables |
| 4 | human select | `<TemplateGallery>` |
| 4 | tool translate | `instantiateTemplate()` shared/templates.ts |
| 4 | human modify | `<SlideEditor>` |
| 5 | human modify | inline cell editing / reload .ipynb |
| 5 | tool modify | `refreshLinkedSlide()` server/tools/refresh.ts (POST /api/refresh) |

## Open choices (defaults taken)
- Layout: three columns. Left is the notebook, centre is the overview strip, right is the deck and slide editor.
- Generation progress is streamed as NDJSON events, one per pipeline step.
- Models: `haiku` for all three roles by default (fast). Override with `MODEL_1`, `MODEL_2`, `MODEL_3`.
