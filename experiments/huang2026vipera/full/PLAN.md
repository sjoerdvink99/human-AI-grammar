# PLAN — System X: text-to-image auditing workbench

The repository is empty (only `design.json`). The design has no references and no images.

## Stack (recommended default, taken)

- **Backend**: Node 20 + Express (ES modules, plain JavaScript with JSDoc). All model steps go through one function,
  `callModel()` in `server/model.js`, which spawns `claude -p --output-format json --json-schema …` with `CLAUDECODE`
  removed from the environment. Swapping the provider means rewriting that one function.
- **Frontend**: one static page (`public/`), vanilla ES modules, no build step. **D3** (served from `node_modules`) is
  `tool_2`, the visualization library: it lays out the scene-graph tree and draws the stacked bar charts embedded in nodes.
- **Persistence**: one audit session held in memory on the server and saved to `data/session.json` after each change.
- **Long-running steps**: every process that calls a model runs as a background *job*; the UI polls `/api/jobs/:id`
  and shows progress, errors and a retry option (`~` handling).
- **Tests**: `node --test` on the deterministic `tool_1` functions.

### Text-to-image model (model_1)
No image API is available. model_1 is implemented as Claude generating a **standalone SVG illustration** per image
(one call per image, so outputs vary). `model_choice` offers the Claude model sizes (`sonnet`, `haiku`, `opus`) as
"image models". model_2 / model_3 / model_4 ("omni-modal") see an image as its SVG source text.

## Representations

| id | type in code | contents | file |
| --- | --- | --- | --- |
| prompt | `Prompt {id, text, model, count}` in `session.prompts` | text-to-image prompt | server/state.js |
| image_count | number field, 1–16 | how many images | public/app.js (generate form) |
| model_choice | `'sonnet'|'haiku'|'opus'` select | image model | public/app.js |
| images | `Image {id, promptId, svg}` in `session.images` | generated images (images_1 = first prompt, images_2 = variation) | server/state.js |
| sampled_images | `Image[]` (≤4) | sample for graph building | server/tools.js `sampleImages` |
| image_scene_graphs | `{objects:[{name, attributes:[{name,value}]}]}` per image | per-image objects/attributes | server/models.js `extractSceneGraph` |
| merged_scene_graph | `MergedObject[]` with support counts | union over images | server/tools.js `mergeSceneGraphs` |
| scene_graph | `Node` tree: root → prompt → object → attribute; versioned with `session.graphVersion` | the audit tree | server/tools.js, server/state.js |
| criterion | `{parentId, type:'object'|'attribute', name, scope:'all'|'parentPresent', values[]}` | criterion form | public/app.js, server/pipeline.js |
| partial_schema | `{promptText, path[], parent, siblings[], criterion}` | graph slice for the criterion | server/tools.js `extractPartialSchema` |
| criterion_labels (+ suggested_/comparison_/relabeled_) | `node.labels[imageId] = {value, source:'model'|'human', modelValue}` | value per image | server/models.js `assignLabel` |
| label_counts (+ variants) | rows `{prompt, value, count}` | counts table | server/tools.js `countLabels` |
| criterion_chart (+ variants) | D3 stacked bar in the node, one bar per prompt branch | chart | public/charts.js |
| suggested_topics | `string[]` | topics to look into | server/models.js `suggestTopics` |
| guidance_topic | string | chosen topic | public/app.js |
| comparison_images | 2 image ids | pair whose differences are explained | server/models.js `suggestCriteria` |
| criterion_suggestions | `{id, parentObject, name, values[], rationale, differences}` | proposed criteria | server/models.js |
| suggestion_confidence | number 0–1 per suggestion | verifier score | server/models.js `rateSuggestions` |
| verified_criterion_suggestions | suggestions with confidence ≥ 0.6 | filtered | server/tools.js `filterByConfidence` |
| prompt_suggestions | `string[]` | word-swap variants | server/models.js `suggestPrompts` |
| relabel_images | image ids (all / affected) | relabel set | server/tools.js `affectedImages` |
| bookmarked_evidence | `Bookmark {id, kind:'image'|'chart', ref, comment}` | evidence | server/state.js |
| notes | string | findings | server/state.js |
| note_completion | string | suggested continuation | server/models.js `completeNotes` |
| audit_report | HTML document with text, images, charts | exported report | server/report.js |

## Transformations (process order)

| process | actor op | function | file |
| --- | --- | --- | --- |
| 1 | model_1 generate~ | `generateImage` | server/models.js |
| 1 | tool_1 select | `sampleImages` | server/tools.js |
| 1 | model_2 extract~ | `extractSceneGraph` | server/models.js |
| 1 | tool_1 compose | `mergeSceneGraphs` | server/tools.js |
| 1 | tool_1 modify | `pruneSceneGraph` → `buildPromptBranch` | server/tools.js |
| 2 | human specify | "+ criterion" form on a node | public/app.js |
| 2/4 | tool_1 modify | `addCriterionNode` | server/tools.js |
| 2/4/6 | tool_1 extract | `extractPartialSchema` | server/tools.js |
| 2/4/5/6 | model_3 assign | `assignLabel` | server/models.js |
| 2/4/5/6 | tool_1 compose | `countLabels` | server/tools.js |
| 2/4/5/6 | tool_2 translate | `drawStackedBar` (D3) | public/charts.js |
| 3 | model_4 generate~ (topics) | `suggestTopics` | server/models.js |
| 3 | human select | topic buttons | public/app.js |
| 3 | model_4 generate~ (criteria) | `suggestCriteria` | server/models.js |
| 3 | model_4 evaluate | `rateSuggestions` | server/models.js |
| 3 | tool_1 select | `filterByConfidence` | server/tools.js |
| 4 | human select | "Apply" on a suggestion card | public/app.js |
| 5 | model_4 generate~ | `suggestPrompts` | server/models.js |
| 5 | human select | "Generate" on a prompt suggestion | public/app.js |
| 5 | model_1 generate~ | `generateImage` | server/models.js |
| 5 | tool_1 expand | `duplicateCriteria` | server/tools.js |
| 6 | human modify | node editor (values, scope) | public/app.js |
| 6 | human select | "Relabel all / affected" | public/app.js |
| 7 | human modify | image label editor | public/app.js |
| 8 | human select | bookmark buttons on images and charts | public/app.js |
| 8 | human specify | notes + per-evidence comments | public/app.js |
| 8 | model_5 expand~ | `completeNotes` | server/models.js |
| 8 | human select | accept / dismiss completion | public/app.js |
| 8 | tool_1 compose | `composeReport` | server/report.js |

## Images
The design contains no images.

## Open choices and defaults taken
- Provider: Claude Code CLI (`claude -p`), model sizes per role configurable with env vars.
- Layout: three columns — left: prompt & image gallery; centre: scene-graph tree with embedded charts;
  right: tabbed side panel (AI guidance, prompt variations, report).
- Confidence threshold: 0.6. Sample size: 4. Image count default 8, max 16.
- Pruning: keep objects seen in ≥ 2 sampled images (or all if only 1 image), ≤ 8 objects, ≤ 4 attributes each.
- Report: self-contained HTML download.
