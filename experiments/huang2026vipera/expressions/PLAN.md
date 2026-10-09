# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
From the expressions it describes **auditing a text-to-image model**: generate a set of images from a prompt,
build a scene graph of what they contain, add auditing criteria (by hand or from model suggestions), label every
image on each criterion, chart the distribution, compare against a second prompt, fix labels, bookmark evidence,
and write an audit report.

Constraint: no image API is available, only the local Claude Code CLI. **model_1 (image generator) is
therefore Claude drawing SVG illustrations**; `model_choice_1` selects which Claude model (haiku / sonnet / opus) draws them.
Every model step goes through one function, `callModel()` in `server/model.ts`.

## Stack (recommended default, taken)
- Vite + React + TypeScript frontend (`src/`), Express + tsx backend (`server/`), shared deterministic tools in `shared/`.
- Project state lives in the client (one reducer) and is autosaved to `data/project.json` via the server.
- Charts: deterministic SVG bar charts produced by `tool_2 translate` (`shared/chart.ts`) so they are real visual artifacts that can be bookmarked and embedded in the report.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| prompt | `string` (prompt_1, prompt_2 kept as prompt list) | T2I prompt | src/state.ts |
| image_count | `number` 1–24 | images to generate | src/components/PromptForm.tsx |
| model_choice | `'haiku'\|'sonnet'\|'opus'` | image model | src/components/PromptForm.tsx |
| images | `GenImage[]` with `set: 'images_1'\|'images_2'` | id, prompt, SVG, model | shared/types.ts |
| sampled_images | `string[]` image ids | sample sent to extraction | shared/tools.ts `selectSample` |
| image_scene_graphs | `ImageSceneGraph[]` | entities → attribute:value per image | shared/types.ts |
| merged_scene_graph / scene_graph | `SceneGraph` (tree: root → prompts, entities → attributes → values; criteria are attribute nodes flagged `criterion`) | versions kept in `sceneGraphHistory` | shared/types.ts |
| criterion | `Criterion` record {id, entity, attribute, options[], source, description} | auditing criterion | shared/types.ts |
| partial_schema | `PartialSchema` (subtree entity → attribute → options) | context for labelling | shared/tools.ts `extractPartialSchema` |
| *_labels | `Labels` map criterionId → imageId → {value, by: model\|human} | categorical label per image | shared/types.ts |
| *_counts | `CountTable` rows {set, option, count} | tabular | shared/tools.ts `composeCounts` |
| *_chart | `Chart` {id, kind, criterionId, svg} | visual | shared/chart.ts |
| suggested_topics | `string[]` | auditing topics | server/operations.ts |
| guidance_topic | `string` | chosen topic | src/components/SuggestPanel.tsx |
| criterion_suggestions / verified_… | `CriterionSuggestion[]` (+ comparisonImageIds, confidence) | suggested criteria | shared/types.ts |
| suggestion_confidence | `number` 0–1 per suggestion | evaluation | SuggestPanel |
| prompt_suggestions | `string[]` | variant prompts | ComparePanel |
| relabel_images | `string[]` image ids | images chosen for relabeling | Gallery |
| bookmarked_evidence | `Evidence[]` (image or chart snapshot) | selection | ReportPanel |
| notes / note_completion | `string` | report notes, model continuation | ReportPanel |
| audit_report | HTML document (text + SVG images + charts) | multimodal | shared/report.ts |

## Transformations

| process | step | function / component |
|---|---|---|
| P1 | model_1 generate~ | `generateImage` server/operations.ts; `runGenerateImages` src/actions.ts |
| P1 | tool_1 select | `selectSample` shared/tools.ts |
| P1 | model_2 extract~ | `extractSceneGraph` server/operations.ts |
| P1 | tool_1 compose | `mergeSceneGraphs` shared/tools.ts |
| P1 | tool_1 modify | `normalizeSceneGraph` shared/tools.ts |
| P2 | human specify | `CriterionForm` src/components/CriteriaPanel.tsx |
| P2/P4 | tool_1 modify | `addCriterion` shared/tools.ts |
| P2/P4/P6 | tool_1 extract | `extractPartialSchema` shared/tools.ts |
| P2/P4/P5/P6 | model_3 assign | `assignLabels` server/operations.ts |
| all | tool_1 compose | `composeCounts` shared/tools.ts |
| all | tool_2 translate | `translateChart` shared/chart.ts |
| P3 | model_4 generate~ (topics) | `suggestTopics` |
| P3 | human select | topic buttons in SuggestPanel |
| P3 | model_4 generate~ (criteria + comparison images) | `suggestCriteria` |
| P3 | model_4 evaluate | `evaluateSuggestions` |
| P3 | tool_1 select | `verifySuggestions` (confidence ≥ 0.6) shared/tools.ts |
| P4 | human select | "Audit with this" button on a verified suggestion |
| P5 | model_4 generate~ | `suggestPrompts` |
| P5 | human select | pick (and optionally edit) a prompt suggestion in ComparePanel |
| P5 | model_1 generate~ | `generateImage` for images_2 |
| P5 | tool_1 expand | `expandSceneGraph` (adds prompt_2 branch) |
| P6 | human modify | editable criterion nodes in SceneGraphView |
| P6 | human select | relabel checkboxes in Gallery |
| P7 | human modify | label chip dropdown on image cards |
| P8 | human select / specify / select | bookmark buttons, notes textarea, accept completion |
| P8 | model_5 expand~ | `completeNote` |
| P8 | tool_1 compose | `composeReport` shared/report.ts |

## Open choices (defaults taken)
- Model provider: Claude Code CLI (`claude -p --output-format json --json-schema`), env without `CLAUDECODE`.
- Model per role: model_1 = user choice (default haiku); model_2, model_4 = sonnet; model_3, model_5 = haiku (env-overridable).
- Persistence: single project JSON on disk.
- Layout: three columns — gallery | scene graph + criteria + charts | tabs (Suggest, Compare, Report).

No images in the design, so nothing to reconcile. No steps added.
