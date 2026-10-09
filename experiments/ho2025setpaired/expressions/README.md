# System X — read a picture book together with a robot

![Screenshot of the rebuilt app](screenshot.webp)

A parent picks a picture book and settings; a model chooses concepts and generates learning contents
(per page, following a pedagogical framework). The parent edits, regenerates or re-targets them, decides
which parts the robot says and which they say, and then the child reads with an on-screen robot that
speaks with facial expressions while the parent voices their own parts.

Implemented from [`design.json`](design.json) (Human-AI grammar). See `PLAN.md` and `NOTES.md`.

## Run

```bash
npm start          # http://localhost:3000  (Node ≥ 20, no dependencies)
npm test           # mock model, full API flow
npm run check      # syntax check of every module
```

Model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`, with
`CLAUDECODE` removed from the environment). Set `CLAUDE_MODEL` to pick a model, `MODEL_PROVIDER=mock`
for offline use, or replace `callModel()` in `server/model.js` to change provider. Robot speech uses macOS
`say` (`ROBOT_VOICE` picks a voice) and falls back to browser speech synthesis elsewhere.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[human_1 select]` book_1 from books_1* | Setup tab, book gallery (`public/app.js` `pick-book`) |
| 1 | `[human_1 specify]` settings_1 | Setup tab, settings form; `server/validate.js validateSettings` |
| 1 | `[tool_1 compose]` generation_request_1 | `server/tools.js composeGenerationRequest` |
| 1 | `[model select]` concepts_1* | `server/steps.js selectConcepts` (fixed set in `server/data/concepts.js`) |
| 1 | `[model generate]~` learning_contents_1* | `server/steps.js generateLearningContents` + `validateLearningContents` |
| 2 | `[human_1 select]` content_part_1, `[human_1 modify]` | Edit tab: click a part's text → inline editor; `POST /api/projects/:id/edit` |
| 3 | `[human_1 select]` content_parts_1 | Edit tab: part checkboxes |
| 3 | `[tool_1 compose]` regeneration_request_1 | `server/tools.js composeRegenerationRequest` |
| 3 | `[model modify]~` | `server/steps.js regenerateParts` |
| 4 | `[human_1 select]` concepts_2 | Edit tab: concept chips → "Apply concept change" |
| 4 | `[tool_1 compose]` concept_request_1 | `server/tools.js composeConceptRequest` |
| 4 | `[model modify]~` | `server/steps.js modifyForConcepts` |
| 5 | `[human_1 specify]` mode_1 | Delegate tab: Robot-led / Parent-led / Together |
| 5 | `[tool_1 assign]` delegation_1 | `server/tools.js assignDelegation` |
| 6 | `[human_1 modify]` delegation_2 | Delegate tab: per-item Robot/Me toggle; `tools.modifyDelegation` |
| 7 | `[tool_1 select]` current_robot_component_1 | `public/shared/session.js selectItem` |
| 7 | `[model select]` robot_expression_1 | `server/steps.js selectRobotExpression` |
| 7 | `[tool_2 translate]` robot_speech_1 | `server/tools.js translateSpeech` |
| 7 | `[tool_3 execute]` robot_presentation_1 | `public/robot.js robotFace` + `speak`, Read tab |
| 7 | `[human_2 specify]` navigation_1 → `[tool_1 select]` (loop) | Read tab: Back / Again / Next buttons → `selectItem` |
| 8 | `[tool_1 select]` current_parent_component_1 | `selectItem` (item delegated to parent) |
| 8 | `[human_1 translate]` parent_speech_1 | Read tab: "Your turn — say this aloud" cue card, "I said it ✓" |

Every version of learning_contents is kept in the project file (`data/projects/<id>.json`); the Edit tab
offers Undo and "compare with previous".
