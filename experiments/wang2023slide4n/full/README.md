# System X — notebook → slides

![Screenshot of the rebuilt app](screenshot.webp)

A web app that helps data scientists turn a computational notebook into presentation slides. It is built from the Human-AI grammar design in [`design.json`](design.json). The plan is in [PLAN.md](PLAN.md), and the decisions the design left open are in [NOTES.md](NOTES.md).

## Run

```bash
npm install
npm run dev      # API on :3001 + Vite UI on http://localhost:5173
# or
npm start        # build the UI, then serve everything on http://localhost:3001
```

All model steps call the locally installed Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment). `server/model.ts › callModel()` is the only provider boundary. You can set a model per role with `MODEL_1`, `MODEL_2`, `MODEL_3` (default `haiku`) and choose the binary with `CLAUDE_BIN`. With `MOCK_MODEL=1`, the app uses deterministic stand-ins; the tests run this way.

```bash
npm run typecheck && npm test            # type check + unit/pipeline tests
node scripts/walkthrough.mjs             # browser walkthrough of all five processes (server must be running on :3001)
python3 scripts/make_sample.py samples/housing_analysis.ipynb   # regenerate the sample notebook
```

## Design → code

| Process | Grammar step | Code |
|---|---|---|
| 1 Locate relevant cells | `[tool extract]` notebook → cell_features* | `server/tools/features.ts › extractCellFeatures` (POST `/api/analyze`) |
| | `[tool match]` → cell_relevance | `server/tools/relevance.ts › computeCellRelevance` |
| | `[tool translate]` → notebook_overview | `client/src/components/NotebookOverview.tsx` |
| | `[human select]` → cell_selection | click rows in the overview or checkboxes in `NotebookPanel.tsx` |
| 2 Generate AI-assisted slide | `[human specify]` → slide_settings | `client/src/components/SettingsForm.tsx` |
| | `[tool extract]` → selected_code*/markdown*/outputs* | `server/pipeline/generate.ts` (step "tool extract (selection)") |
| | `[tool match]` → template_titles* | `server/tools/templates.ts › matchTemplateTitles` |
| | `[tool extract]` → markdown_title | `server/tools/templates.ts › extractMarkdownTitle` |
| | `[model_1 generate]~` → gnn_title | `server/pipeline/models.ts › generateGnnTitle` |
| | `[model_2 generate]~` → t5_title | `server/pipeline/models.ts › generateT5Title` |
| | `[tool compose]` → title_candidates* | `server/tools/grouping.ts › composeTitleCandidates` |
| | `[tool compose]` → code_groups* | `server/tools/grouping.ts › composeCodeGroups` |
| | `[model_3 generate]~` → bullet_points* | `server/pipeline/models.ts › generateBulletPoints` |
| | `[tool assign]` → cell_groups* | `server/tools/layout.ts › assignCellGroups` |
| | `[tool compose]` → narrative_backbone | `server/tools/layout.ts › composeNarrativeBackbone` |
| | `[tool translate]` → slide | `server/tools/layout.ts › renderSlide`, shown by `SlideCanvas.tsx` |
| 3 Refine | `[human select]` → title_choice | `client/src/components/TitleChooser.tsx` |
| | `[human modify]` slide_1 → slide_2 | `client/src/components/SlideEditor.tsx` + `SlideCanvas.tsx` (drag, resize, edit, add/remove) |
| 4 Manual slide | `[human select]` slide_templates* → template_choice | `client/src/components/TemplateGallery.tsx` |
| | `[tool translate]` → manual_slide | `shared/templates.ts › instantiateTemplate` |
| | `[human modify]` → manual_slide_2 | `SlideEditor.tsx` |
| 5 Update linked slide | `[human modify]` notebook_1 → notebook_2 | inline cell editing in `NotebookPanel.tsx`, or "Reload notebook file" in `App.tsx` |
| | `[tool modify]` slide_2 → slide_3 | `server/tools/refresh.ts › refreshLinkedSlide` (POST `/api/refresh`) |

Types for every representation are in `shared/types.ts`, named after the design identifiers.
