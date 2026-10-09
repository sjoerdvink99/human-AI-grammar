# System X — text-to-image audit

> No screenshot: this rebuild crashes when it loads (React error #185, maximum update depth exceeded), so the page stays blank.

Built from `design.json` (Human-AI grammar, 8 processes). Generate a set of images for a prompt, build a scene graph of
what they contain, define or accept suggested auditing criteria, have a model label every image, inspect the
distributions, compare against a second prompt, fix labels, bookmark evidence and export an audit report.

Images are drawn by Claude as SVG, because the only model available is the local Claude Code CLI.

## Run

```bash
npm install
npm run dev        # server on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # http://localhost:8787
```

Requires the `claude` CLI on `PATH` and logged in. Every model step goes through `callModel()` in
`server/model.ts` (`claude -p --output-format json --json-schema …`, spawned without `CLAUDECODE`). To swap
providers, replace that one function. Environment overrides: `MODEL_2`, `MODEL_3`, `MODEL_4`, `MODEL_5`
(model aliases per role), `MODEL_CONCURRENCY` (default 4), `CLAUDE_BIN`.

Checks: `npm run typecheck`, `npm test`, `npm run build`; `npx tsx scripts/walkthrough.ts` runs every model step once against a running server.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_1 generate]~` prompt_1 + image_count_1 + model_choice_1 → images_1 | `generateImage` server/operations.ts · `runProcess1`/`generateSet` src/actions.ts · `PromptForm` |
| 1 | `[tool_1 select]` → sampled_images_1 | `selectSample` shared/tools.ts |
| 1 | `[model_2 extract]~` → image_scene_graphs_1 | `extractSceneGraph` server/operations.ts |
| 1 | `[tool_1 compose]` → merged_scene_graph_1 | `mergeSceneGraphs` shared/tools.ts |
| 1 | `[tool_1 modify]` → scene_graph_1 | `normalizeSceneGraph` shared/tools.ts |
| 2 | `[human specify]` → criterion_1 | criterion form in `CriteriaPanel` · `runProcess2` · `cleanCriterion` |
| 2, 4 | `[tool_1 modify]` → scene_graph_2 / _3 | `addCriterion` shared/tools.ts |
| 2, 4, 6 | `[tool_1 extract]` → partial_schema | `extractPartialSchema` shared/tools.ts |
| 2, 4, 5, 6 | `[model_3 assign]` → *_labels | `assignLabels` server/operations.ts · `labelAndChart` src/actions.ts |
| 2, 4, 5, 6 | `[tool_1 compose]` → *_counts | `composeCounts` shared/tools.ts |
| 2, 4, 5, 6 | `[tool_2 translate]` → *_chart | `translateChart` shared/chart.ts |
| 3 | `[model_4 generate]~` → suggested_topics_1 | `suggestTopics` · `runSuggestTopics` · `SuggestPanel` |
| 3 | `[human select]` → guidance_topic_1 | topic buttons / custom topic in `SuggestPanel` · `runChooseTopic` |
| 3 | `[model_4 generate]~` → comparison_images_1 + criterion_suggestions_1 | `suggestCriteria` |
| 3 | `[model_4 evaluate]` → suggestion_confidence_1 | `evaluateSuggestions` |
| 3 | `[tool_1 select]` → verified_criterion_suggestions_1 | `verifySuggestions` shared/tools.ts |
| 4 | `[human select]` → criterion_2 | "Audit with this criterion" in `SuggestPanel` · `runProcess4` |
| 5 | `[model_4 generate]~` → prompt_suggestions_1 | `suggestPrompts` · `runSuggestPrompts` · `ComparePanel` |
| 5 | `[human select]` → prompt_2 | prompt chips + editable field in `ComparePanel` |
| 5 | `[model_1 generate]~` → images_2 | `runComparePrompt` → `generateSet('images_2')` |
| 5 | `[tool_1 expand]` → scene_graph_4 | `expandSceneGraph` shared/tools.ts |
| 6 | `[human modify]` → scene_graph_5 | criterion "edit" in `SceneGraphView` · `editCriterion` |
| 6 | `[human select]` → relabel_images_1 | "relabel images…" + gallery checkboxes · `toggleRelabelImage` · `runRelabel` |
| 7 | `[human modify]` criterion_labels_1 → _2 | label dropdowns on gallery cards · `setLabel` |
| 8 | `[human select]` → bookmarked_evidence_1 | ☆ on image cards and charts · `toggleEvidence` |
| 8 | `[human specify]` → notes_1 | Findings textarea in `ReportPanel` · `setNotes` |
| 8 | `[model_5 expand]~` → note_completion_1 | `completeNote` · `runCompleteNote` |
| 8 | `[human select]` → notes_2 | Accept / Dismiss · `acceptCompletion` |
| 8 | `[tool_1 compose]` → audit_report_1 | `composeReport` shared/report.ts · Preview / Download |
