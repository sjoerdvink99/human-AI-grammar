# System X: notebook → slides

![Screenshot of the rebuilt app](screenshot.webp)

A web app, built from `design.json` (Human-AI grammar), that turns selected cells of a Jupyter notebook
into presentation slides. Users can edit the slides directly, build slides from layout templates, and keep
slides in sync when the notebook changes.

## Run

```bash
npm install
npm run dev        # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on :8787 serving dist/
```

The backend calls the locally installed Claude Code CLI (`claude -p --output-format json --json-schema …`)
with `CLAUDECODE` removed from the environment. `CLAUDE_BIN` overrides the executable. To change provider,
replace `callModel()` in `server/model.ts`; every model step goes through it.

`npm test` runs the unit tests (deterministic steps, using a fake model). `npm run typecheck` runs the type checker.
`scripts/ui-walkthrough.cjs` drives the running app through all five processes with Playwright.
`scripts/make-sample.mjs` regenerates `public/sample.ipynb`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `notebook_1` | `parseIpynb()` in `src/pipeline/notebook.ts`, notebook versions in `App.tsx` (`notebooks`) |
| 1 | `[tool extract]` → `cell_features_1*` | `extractCellFeatures()` in `src/pipeline/process1.ts` |
| 1 | `[tool match]` → `cell_relevance_1` | `matchCellRelevance()` in `src/pipeline/process1.ts` |
| 1 | `[tool translate]` → `notebook_overview_1` | `src/components/NotebookOverview.tsx` |
| 1 | `[human select]` → `cell_selection_1` | `toggle()` in `App.tsx` (overview and notebook gutter; shift-click for a range) |
| 2 | `[human specify]` → `slide_settings_1` | `src/components/SlideSettingsForm.tsx` |
| 2 | `[tool extract]` → `selected_code/markdown/outputs_1*` | `extractSelected()` in `src/pipeline/process2.ts` |
| 2 | `[tool match]` → `template_titles_1*` | `matchTemplateTitles()` + `src/pipeline/titleTemplates.ts` |
| 2 | `[tool extract]` → `markdown_title_1` | `extractMarkdownTitle()` |
| 2 | `[model_1 generate]~` → `gnn_title_1` | `generateGnnTitle()` in `server/prompts.ts`, `POST /api/gnn-title` |
| 2 | `[model_2 generate]~` → `t5_title_1` | `generateT5Title()` in `server/prompts.ts`, `POST /api/t5-title` |
| 2 | `[tool compose]` → `title_candidates_1*` | `composeTitleCandidates()` |
| 2 | `[tool compose]` → `code_groups_1*` | `composeCodeGroups()` |
| 2 | `[model_3 generate]~` → `bullet_points_1*` | `generateBullets()` + `validateBullets()` in `server/prompts.ts`, `POST /api/bullets` |
| 2 | `[tool assign]` → `cell_groups_1*` | `assignCellGroups()` |
| 2 | `[tool compose]` → `narrative_backbone_1` | `composeNarrativeBackbone()` |
| 2 | `[tool translate]` → `slide_1` | `translateToSlide()`; whole process in `runProcess2()` |
| 3 | `[human select]` → `title_choice_1` | title chips, `chooseTitle()` in `App.tsx` |
| 3 | `[human modify]` → `slide_2` | `src/components/SlideCanvas.tsx` (drag, resize, inline edit, delete, insert output); each edit is a new version |
| 4 | `(slide_templates_1)*` + `[human select]` | `SLIDE_TEMPLATES` in `src/pipeline/templates.ts`, `src/components/TemplateGallery.tsx` |
| 4 | `[tool translate]` → `manual_slide_1` | `slideFromTemplate()` |
| 4 | `[human modify]` → `manual_slide_2` | `SlideCanvas` |
| 5 | `[human modify]` → `notebook_2` | `NotebookView.tsx` (edit sources and text outputs) → `commitNotebook()` in `App.tsx` |
| 5 | `[tool modify]` → `slide_3` | `syncSlideWithNotebook()` in `src/pipeline/process5.ts` |
| 5 → 2 | rerun with `cell_selection_1` | "Regenerate this slide" button |

Typed state for every representation is in `src/types.ts`.
