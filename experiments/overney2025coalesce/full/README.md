# System X — Questionnaire Studio

![Screenshot of the rebuilt app](screenshot.webp)

A mixed-initiative questionnaire-authoring app for civic leaders. It drafts surveys, interview guides, and conversation guides from project context. It also rewords questions, checks their quality, and analyzes topic coverage. The user can edit or override every suggestion. Built from `design.json` (Human-AI grammar design).

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. Every model step runs `claude -p`.

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
npm test           # unit tests (model calls mocked)
npm run typecheck
```

Environment variables:
- `MODEL_1`: model for `model_1` (default `sonnet`).
- `MODEL_2`: model for `model_2` (default `haiku`).
- `CLAUDE_BIN`: path to the CLI.
- `PORT`: server port.

Projects are stored as JSON in `data/projects/`.

The model provider sits behind one function, `callModel()` in `server/llm.ts`. To use a different provider, replace `runClaudeCli()` in that file.

## Layout

- `#/`: project list.
- `#/new`: launch page with the context questions (process 1). **Create project** runs process 2 and starts process 8.
- `#/p/<id>`: the editor.
  - Left: the questionnaire document (process 3), with **Reword**, **Custom reword**, and **Check** on each question.
  - Right panel, **Question assist** tab: processes 4–7.
  - Right panel, **Topics** tab: processes 8–11.
  - Right panel, **Context** tab: the project context.
  - Top bar: **Undo**, which steps back through questionnaire versions, and **Regenerate draft**.

## Design → code map

| Process | Step | Implementation |
| --- | --- | --- |
| 1 Verify project context | `[model_2 generate]~` context_suggestions | `suggestContextDetail()` in `server/ai.ts`, prompt `contextSuggestionPrompt()` in `server/prompts.ts`, `POST /api/ai/context-suggestions` |
| | `[human modify]` (loop) | `ContextAnswer` in `client/src/components/LaunchPage.tsx`: **Add** appends a suggestion, the textarea stays editable, **New suggestions** repeats the step |
| 2 Generate initial questionnaire | `[tool_1 compose]` draft_prompt | `composeDraftPrompt(context, DESIGN_GUIDANCE)` in `server/prompts.ts`; guidance in `server/guidance.ts` |
| | `[model_1 generate]~` questionnaire | `generateQuestionnaire()` in `server/ai.ts`, called by `POST /api/projects` (and by **Regenerate draft** through `POST /api/ai/questionnaire`) |
| 3 Manually edit questionnaire | `[human modify]` | `client/src/components/QuestionnaireEditor.tsx` with the pure operations in `client/src/qops.ts`; versions are kept in `Project.questionnaireHistory` (`commit()` in `Editor.tsx`) |
| 4 Generate question rewordings | `[human select]` reword_target | **✦ Reword** button on a question (`QuestionnaireEditor.tsx`) |
| | `[model_2 generate]~` rewordings | `rewordQuestion()` (question, project context, neighbouring questions), `POST /api/ai/rewordings` |
| | `[human select]` → `[human modify]` | `Alternatives` in `client/src/components/AssistPanel.tsx`: pick, edit, then **Replace question** |
| 5 Generate customized rewordings | `[human select]` + `[human specify]` | **✎ Custom reword** button and the request textarea in `AssistPanel.tsx` |
| | `[model_2 generate]~` custom_rewordings | `customRewordQuestion()`, `POST /api/ai/custom-rewordings` |
| | `[human select]` → `[human modify]` | `Alternatives` in `AssistPanel.tsx` |
| 6 Check question quality | `[human select]` check_target | **✓ Check** button on a question |
| | `[model_2 evaluate]~` quality_checks + raw_rationales | `checkQuality()`: three parallel classifier prompts (`classifyPrompt(dim)`), `POST /api/ai/quality-checks` |
| | `[model_2 modify]~` rationales | `explainPrompt()` inside `checkQuality()`; the UI shows the friendly text, and the raw rationale under a disclosure |
| 7 Apply question improvement suggestions | `[model_1 generate]~` check_rewordings | `improveQuestion()`, `POST /api/ai/check-rewordings`; starts automatically when a check flags an issue (`runCheck` in `AssistPanel.tsx`) |
| | `[human select]` → `[human modify]` | `Alternatives` with **Replace question** or **Keep original question** |
| 8 Analyze questionnaire topics | `[model_1 generate]~` topics | `identifyTopics()`, run at project creation (`POST /api/projects`); can be run again with **Re-identify** |
| | `[model_1 assign]` topic_assignments | `assignTopics()`, **Analyze topics** button, `POST /api/ai/topic-assignments` |
| | `[tool_2 translate]` topic_distribution | `client/src/components/TopicChart.tsx`: React/SVG stacked bar chart (questions per topic, stacked by section) with hover highlighting and a table view |
| 9 Edit detected topics | `[human modify]` topics_1 → topics_2 | topic list editor in `client/src/components/TopicsPanel.tsx` (rename, remove, add) |
| 10 Suggest topic additions | `[human select]` addition_topic | click a bar or a topic name (`TopicsPanel.tsx`) |
| | `[model_1 generate]~` addition_suggestions | `suggestAdditions()`, `POST /api/ai/addition-suggestions` |
| | `[human select]` → `[human modify]` | `AdditionCard`: **Choose…**, edit wording, format, time, and section, then **Add to questionnaire** |
| 11 Suggest topic deletions | `[human select]` deletion_topic | the same topic selection; the button is enabled when the topic has at least two questions |
| | `[model_1 evaluate]~` deletion_suggestions | `suggestDeletions()`, `POST /api/ai/deletion-suggestions`; output is filtered to question ids that are in the topic |
| | `[human select]` → `[human modify]` | **Delete question** (with confirmation) in `TopicsPanel.tsx` |

Typed representations live in `shared/schemas.ts`. The zod schemas there validate model output and generate the JSON Schema passed to `claude --json-schema`.
