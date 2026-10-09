# PLAN — System X (stagewise UI co-critique)

The design has one process, no references, and no images. The empty repository gets a minimal stack:

- **Backend:** Node 20 + Express (`server/`). Each model step is one HTTP endpoint and one prompt. Every model call goes through `callModel()` in `server/llm.mjs`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
- **Frontend:** a single page in vanilla JS with no build step (`public/`). The screenshot stays on the left with section and component boxes drawn over it. The stage pipeline is on the right.
- **State:** the client holds every representation and saves it to `localStorage`. Each request sends only the representations in the step's preceding state.
- **Tests:** `node --test`, covering the validators and prompt builders.

## Representations

| id | type | contents | file |
|---|---|---|---|
| screenshot | data URL (PNG/JPEG) | mobile UI screenshot | `public/app.js` (`state.screenshot`) |
| task | string | user task the screen supports | `state.task` |
| default_guidelines | `Guideline[]` | Nielsen's 10 heuristics `{id,title,description}` | `server/defaults.mjs` |
| sections | `Section[]` `{id,name,description,bbox}` | the screen's sections; v1 = model, v2 = after designer edits | `state.sections` / `state.sections_v1` |
| components | `Component[]` `{id,section_id,name,type,bbox}` | the UI components in each section | `state.components` |
| component_analyses | `ComponentAnalysis[]` `{component_id,component_name,section_id,visual,functional}` | visual and functional descriptions of each component | `state.component_analyses` |
| section_analyses | `SectionAnalysis[]` `{section_id,section_name,role,summary}` | each section's role | `state.section_analyses` |
| priorities | string | what the designer wants the evaluation to focus on | `state.priorities` |
| guidelines | `Guideline[]` `{id,title,description,source}` | heuristics combined with priorities; every round is kept | `state.guidelines`, `state.guideline_history` |
| guideline_notes | string | the designer's revisions to the guidelines | `state.guideline_notes` |
| section_gaps | `Gap[]` `{id,section_id,guideline_ids,problem,severity}` | usability problems per section | `state.section_gaps` |
| component_gaps | `Gap[]` `{id,component_id,guideline_ids,problem,severity}` | usability problems per component | `state.component_gaps` |
| root_causes | `RootCause[]` `{id,cause,gap_ids}` | related problems grouped by their underlying cause | `state.root_causes` |
| critiques | `Critique[]` `{id,title,problem,root_cause,affected,guideline_ids,severity,fix}` | the final critique with problems and proposed fixes | `state.critiques` |

All schemas and validators are in `server/schemas.mjs`. Validators enforce the referential constraints: a component must name an existing section, an analysis must name an existing component, a gap must name an existing section or component and existing guidelines, and a root cause must name existing gaps.

## Transformations (process order)

| # | actor op | endpoint / function | UI |
|---|---|---|---|
| 1 | model_1 extract → sections_1 | `POST /api/sections` · `extractSections` | Perception › Sections "Detect sections" |
| 2 | human modify → sections_2 | editable section list + box redraw on the screenshot | Sections card |
| 3 | model_1 extract → components_1 | `POST /api/components` · `extractComponents` | Perception › Components |
| 4 | human modify → components_2 | editable component list | Components card |
| 5 | model_1 generate~ → component_analyses_1 | `POST /api/component-analyses` · `generateComponentAnalyses` | Perception › Component analyses |
| 6 | human modify → component_analyses_2 | editable analyses | |
| 7 | model_1 compose~ → section_analyses_1 | `POST /api/section-analyses` · `composeSectionAnalyses` | Comprehension |
| 8 | human modify → section_analyses_2 | editable analyses | |
| 9 | human specify → priorities_1 (+ default_guidelines_1) | priorities textarea, shows the default heuristics | Projection › Guidelines |
| 10 | model_2 compose~ → guidelines_1 | `POST /api/guidelines` · `composeGuidelines` | |
| 11 | human specify → guideline_notes_1 | revision notes textarea | |
| 12 | model_2 modify~ → guidelines_1 (loop) | `POST /api/guidelines/revise` · `reviseGuidelines` | "Revise again"; earlier rounds stay viewable |
| 13 | model_2 evaluate~ → section_gaps_1 | `POST /api/section-gaps` · `evaluateSections` | Projection › Section gaps |
| 14 | human modify → section_gaps_2 | editable gaps | |
| 15 | model_2 evaluate~ → component_gaps_1 | `POST /api/component-gaps` · `evaluateComponents` | Projection › Component gaps |
| 16 | human modify → component_gaps_2 | editable gaps | |
| 17 | model_2 compose~ → root_causes_1 | `POST /api/root-causes` · `composeRootCauses` | Projection › Root causes (read-only, per the design) |
| 18 | model_2 generate~ → critiques_1 | `POST /api/critiques` · `generateCritiques` | Projection › Critique |
| 19 | human modify → critiques_2 | editable critique cards, export to Markdown/JSON | |

## Open choices (my defaults)

- **Model provider:** the local Claude Code CLI behind `callModel()`. model_1 is a vision-language configuration: it gets the screenshot through the Read tool and a perception system prompt. The design leaves model_2 unspecified ("model_2 = ."), so model_2 is a separate evaluator configuration with its own system prompt. The screenshot is part of every model_2 state, so model_2 can read it too.
- **Persistence:** the browser's `localStorage`, with JSON export and import.
- **Layout:** two panes. The screenshot with overlays is on the left; on the right, a stage stepper (Perception / Comprehension / Projection) holds one card per step.
- **Invalidation:** re-running or editing an upstream step marks downstream steps as stale. They are not deleted automatically.
- **Default guidelines:** Nielsen's 10 usability heuristics.
