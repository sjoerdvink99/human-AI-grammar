# Questionnaire Co-Designer

![Screenshot of the rebuilt app](screenshot.webp)

An AI-assisted survey questionnaire design tool, implemented from the Human-AI grammar design in `design.json` ("System X").

## Run

```bash
npm start            # http://localhost:3000 — model steps call the local `claude` CLI
npm run start:mock   # offline: canned model outputs (MOCK_MODEL=1)
npm test             # node --test (mock provider)
npm run check        # syntax check
```

Requirements: Node ≥ 20 and a logged-in `claude` CLI on `PATH`. No npm dependencies.
Model roles are configurable: `MODEL_1` (default `sonnet`), `MODEL_2` (default `haiku`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`.

All model calls go through `callModel()` in `lib/model.js`, which runs
`claude -p … --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.
Swap that one function to change provider.

## Design → code map

| Process | Step | Implementation |
|---|---|---|
| 1 | `[model_2 generate]~` project_context → context_suggestions* | `suggestContext()` `lib/operations.js`; "Suggest improvements" in the context panel (`renderContext`, `public/app.js`) |
| 1 | `[human modify]` → project_context (loop) | context form fields; "Suggest again" repeats the round |
| 2 | `[tool_1 compose]` project_context + design_guidance → draft_prompt | `composeDraftPrompt()` `lib/tools.js` (live preview under "Draft prompt") |
| 2 | `[model_1 generate]~` draft_prompt → questionnaire | `generateQuestionnaire()` `lib/operations.js`; validated by `validateQuestionnaire()` `lib/schemas.js` |
| 3 | `[human modify]` questionnaire_1 → questionnaire_2 | inline editor (`renderQuestion`, `onQuestionnaire*`), versions via `commit()` / Undo / History |
| 4 | `[human select]` reword_target | "Reword" on a question, ✎ on an option (`startReword`) |
| 4 | `[model_2 generate]~` → rewordings* | `rewordOptions()` |
| 4 | `[human select]` chosen_rewording, `[human modify]` → questionnaire_2 | radio choice + editable text + "Apply" (`applyRewording`) |
| 5 | `[human select]` custom_reword_target, `[human specify]` reword_request | "Reword with request…" + request field (`startCustomReword`) |
| 5 | `[model_2 generate]~` → custom_rewordings* → select → modify | `rewordOptions({request})`, then same choose/edit/apply UI |
| 6 | `[human select]` check_target | "Check quality" (`startQualityCheck`) |
| 6 | `[model_2 evaluate]~` → quality_checks + raw_rationales* | `checkQuality()` (fixed criteria in `QUALITY_CRITERIA`) |
| 6 | `[model_2 modify]~` raw_rationales → rationales | `refineRationales()` |
| 7 | `[model_1 generate]~` → check_rewordings* → select → modify | `fixFromChecks()`; "Suggest fixes", editable revision, "Replace Qn" (`applyCheckRewording`) |
| 8 | `[model_1 generate]~` → topics* | `generateTopics()`; "Analyze topics" |
| 8 | `[model_1 assign]` → topic_assignments* | `assignTopics()` (labels validated against topics) |
| 8 | `[tool_2 translate]` → topic_distribution | `topicDistribution()` `lib/tools.js` (SVG bar chart) |
| 9 | `[human modify]` topics_1 → topics_2 | editable topic list in the Topics tab (`onTopicsChange`, `onTopicsClick`) |
| 10 | `[human select]` addition_topic → `[model_1 generate]~` addition_suggestions* → select → modify | click bar → "+ Suggest questions" → `suggestAdditions()` → edit + position → "Insert question" |
| 11 | `[human select]` deletion_topic → `[model_1 evaluate]~` deletion_suggestions* → select → modify | click bar → "− Suggest removals" → `suggestDeletions()` → "Remove Qn" |

See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
