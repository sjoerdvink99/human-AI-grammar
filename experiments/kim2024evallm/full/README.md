# System X — prompt comparison & evaluation workbench

![Screenshot of the rebuilt app](screenshot.webp)

You write two prompt templates. A language model generates paired outputs on sampled inputs, and a second language model compares them on criteria you define. You can then refine the prompts and criteria, check the evaluator against your own judgments, and run larger experiments that report test–retest and inter-rater reliability. Built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm start          # builds the UI and serves everything on http://localhost:3001
# or, for development with hot reload:
npm run dev        # API on :3001, UI on http://localhost:5173
```

Requirements: Node 20+ and the Claude Code CLI (`claude`) on the PATH and logged in. There is no API key. Every language-model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. The embedding model, `all-MiniLM-L6-v2`, is downloaded on first use. If it cannot be loaded, a hashed TF-IDF vectorizer is used instead (`EMBEDDINGS=tfidf` forces this).

Environment variables: `PORT` (3001), `MODEL_CONCURRENCY` (4 parallel CLI calls), `CLAUDE_BIN`, `WORKSPACE_FILE` (`data/workspace.json`).

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 Compare and refine prompts | human specify | `web/src/panels/PromptsPanel.tsx` (prompt_templates, evaluation_settings) |
| | tool_1 compose | `composeGenerationPrompt` · `server/compose.ts` |
| | model_1 generate~ | `generateOutput` · `server/llm-steps.ts` → `callModel` · `server/llm.ts` |
| | tool_1 compose | `composeEvaluationPrompt` · `server/compose.ts` |
| | model_2 evaluate~ | `evaluatePair` · `server/llm-steps.ts` (schema-validated; evidence checked with `validateEvidence`) |
| | tool_1 evaluate | `aggregateComparisons`, `performanceOverview` · `shared/stats.ts` |
| | human modify (loop) | edit prompts/criteria → “Run again”; rounds kept as chips in `WorkspaceView.tsx` |
| 2 Manually sample inputs | human select | checkbox list · `web/src/panels/DatasetPanel.tsx` |
| 3 Prepare dataset | model_3 translate | `embedTexts` · `server/embed.ts` (runs on upload, `server/index.ts`) |
| | tool_2 assign | `kmeans` · `server/cluster.ts` |
| 4 Diverse sampling | tool_1 select | `diverseSample` · `server/sampling.ts` (“Sample diverse” button) |
| 5 Define criteria | human specify | `CriteriaPanel` · `web/src/panels/CriteriaPanel.tsx` |
| 6 Adapt from dictionary | human select / modify | `DictionaryPicker` (CriteriaPanel.tsx), dictionary in `shared/dictionary.ts` |
| 7 Review criteria | tool_1 compose | `composeReviewPrompt` · `server/compose.ts` |
| | model_2 generate~ | `reviewCriteria` · `server/llm-steps.ts` (button, or auto after 6 s pause in editing) |
| | human select / modify | suggestion checkboxes → `applyRevisions` · `shared/revisions.ts`, then normal editing |
| 8 Inspect evaluations | human select | click a verdict cell · `ResultsTable` (`web/src/components/Results.tsx`) |
| | tool_1 extract | `extractEvaluationDetail` · Results.tsx |
| | tool_1 translate | `HighlightedText` + `findSpans` · `web/src/components/common.tsx`, `shared/evidence.ts` |
| 9 Validation | human select | sample checklist · `web/src/views/ValidationView.tsx`, `setValidationSamples` · `server/validation.ts` |
| | human evaluate | A / Tie / B buttons per criterion (ground_truth_judgments) |
| | tool_1 compose → model_2 evaluate~ | `startValidation` → `evaluateAll` · `server/pipeline.ts` |
| | tool_1 evaluate | `validationAccuracy` · `shared/stats.ts` |
| 10 Large-scale experiment | human specify | settings form · `web/src/views/ExperimentView.tsx` |
| | tool_1 select | `diverseSample` in `startExperiment` · `server/experiments.ts` |
| | compose / model_1 / compose / model_2 | `generateAll`, `evaluateAll` · `server/pipeline.ts` |
| | tool_1 evaluate | `aggregateComparisons`, `performanceOverview`, `testRetestReliability` (Fleiss κ) · `shared/stats.ts` |
| | tool_1 translate | experiment_overview charts · `StackedBars` in ExperimentView.tsx |
| 11 Alternative evaluator | model_4 evaluate~ | second `evaluateAll` with `alternativeEvaluatorModel` · `server/experiments.ts` |
| | tool_1 evaluate | `interRater` (agreement categories, Fleiss κ) · `shared/stats.ts` |
| | tool_1 translate | inter-rater chart · ExperimentView.tsx |
| 12 / 13 Inspect inconsistencies / disagreements | human select | click a bar segment (experiment_filter / agreement_filter) |
| | tool_1 select | `filterSamples` · ExperimentView.tsx → `FilteredSample` list |
| 14 Evaluation history | tool_1 compose | `recordSession` · `server/runs.ts` (runs automatically after each round) |
| | tool_1 translate / human select / tool_1 extract | `HistoryView`, `extractHistoricalDefinition` · `web/src/views/HistoryView.tsx` |
| 15 External outputs | tool_1 compose → model_2 evaluate~ → tool_1 evaluate | `startUploadRun` · `server/runs.ts`; UI `web/src/views/UploadView.tsx` |

The model provider can be swapped by replacing the body of `callModel` in `server/llm.ts`. The embedding provider is behind `embedTexts` in `server/embed.ts`.
