# PLAN — System X (UI screenshot critique pipeline)

The design has one process, no goal/description, no representation descriptions, no references and no images.
From the identifiers I infer the system: a designer uploads a **UI screenshot** and describes the **user task**;
a model segments the screen into **sections** and **components**, analyses them, then a second model role turns
default design **guidelines** + the designer's **priorities** into tailored guidelines, finds **gaps** at section and
component level, composes **root causes**, and writes final **critiques** that the designer edits.

Per the experiment instructions, every choice below takes my recommended default without waiting for confirmation.

## Stack (repository is empty)

- Backend: Node 20, zero dependencies (`node:http`), ES modules. `server.mjs`.
- Model access: one function `callModel()` in `lib/model.mjs` that spawns `claude -p --output-format json --json-schema …`
  with `CLAUDECODE` removed from the environment. The screenshot is passed by file path and the CLI is allowed only the
  `Read` tool on the uploads directory. A `mock` provider (env `MODEL_PROVIDER=mock`) exists for tests.
- Frontend: static vanilla JS + SVG overlay (`public/`). No build step.
- Persistence: session state in browser `localStorage`; screenshots stored on disk in `data/uploads/`.
- Tests: `node --test` with the mock provider.

## Representations

| id | type (role medium) | contents (inferred) | file |
|---|---|---|---|
| screenshot | artifact visual | uploaded PNG/JPEG of a UI; stored as `{id, url, width, height}` | server.mjs (upload), public/app.js |
| task | instruction language | what the end user is trying to do with this UI | public/app.js |
| default_guidelines | instruction record* | `{id, title, description, source}` built-in general UI guidelines | lib/defaultGuidelines.mjs |
| sections | artifact record* | `{id, name, description, bbox{x,y,w,h} in % of image}` | lib/steps.mjs (schema), app.js (editor) |
| components | artifact record* | `{id, section_id, name, type, description, bbox}` | idem |
| component_analyses | artifact record* | `{component_id, component_name, section_id, type, bbox, function, task_relevance, observations}` (self-contained because components drop out of state later) | idem |
| section_analyses | artifact record* | `{section_id, section_name, bbox, purpose, summary, layout_notes, component_ids}` | idem |
| priorities | instruction language | designer's critique priorities | app.js |
| guidelines | instruction record* | `{id, title, description, rationale, priority, derived_from[]}` tailored to task | idem |
| guideline_notes | instruction language | feedback for revising guidelines (loop) | app.js |
| section_gaps | evaluation record* | `{id, section_id, section_name, guideline_id, title, description, evidence, severity}` | idem |
| component_gaps | evaluation record* | `{id, component_id, component_name, section_id, guideline_id, title, description, evidence, severity, related_section_gap_ids[]}` | idem |
| root_causes | artifact record* | `{id, title, explanation, gap_ids[]}` | idem |
| critiques | evaluation record* | `{id, title, location, problem, guideline, severity, suggestion}` self-contained (final state holds only critiques) | idem |

## Transformations (process order)

| # | actor op | function / component | file |
|---|---|---|---|
| 1 | model_1 extract → sections_1 | `extractSections` | lib/steps.mjs |
| 2 | human modify → sections_2 | Sections stage editor + box drawing on screenshot | public/app.js |
| 3 | model_1 extract → components_1 | `extractComponents` | lib/steps.mjs |
| 4 | human modify → components_2 | Components stage editor | public/app.js |
| 5 | model_1 generate~ → component_analyses_1 | `generateComponentAnalyses` | lib/steps.mjs |
| 6 | human modify → component_analyses_2 | Component analyses editor | public/app.js |
| 7 | model_1 compose~ → section_analyses_1 | `composeSectionAnalyses` | lib/steps.mjs |
| 8 | human modify → section_analyses_2 | Section analyses editor | public/app.js |
| 9 | human specify → priorities_1 (+ default_guidelines_1 shown) | Priorities stage | public/app.js |
| 10 | model_2 compose~ → guidelines_1 | `composeGuidelines` | lib/steps.mjs |
| 11 | human specify → guideline_notes_1 | Guidelines stage notes box | public/app.js |
| 12 | model_2 modify~ → guidelines_1 (loop back) | `modifyGuidelines`; "Revise guidelines" button, earlier rounds kept | lib/steps.mjs, app.js |
| 13 | model_2 evaluate~ → section_gaps_1 | `evaluateSectionGaps` | lib/steps.mjs |
| 14 | human modify → section_gaps_2 | Section gaps editor | public/app.js |
| 15 | model_2 evaluate~ → component_gaps_1 | `evaluateComponentGaps` | lib/steps.mjs |
| 16 | human modify → component_gaps_2 | Component gaps editor | public/app.js |
| 17 | model_2 compose~ → root_causes_1 | `composeRootCauses` | lib/steps.mjs |
| 18 | model_2 generate~ → critiques_1 | `generateCritiques` (runs automatically after 17) | lib/steps.mjs |
| 19 | human modify → critiques_2 | Critiques editor + export | public/app.js |

model_1 = "UI analyst" system prompt; model_2 = "design critic" system prompt; separately configurable models via `MODEL_1`/`MODEL_2` env.

## Images
None in the design.

## Open choices and defaults taken
- Provider: Claude Code CLI (required). Persistence: localStorage. Layout: screenshot left, stepper right.
- Bounding boxes as percentages of image size; drawn/moved/resized on an SVG overlay.
- Going back to an earlier stage discards downstream results (after a confirm).
