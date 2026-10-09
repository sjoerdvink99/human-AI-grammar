# Story Buddy (System X)

![Screenshot of the rebuilt app](screenshot.webp)

An LLM-assisted educational web app, built from the Human-AI grammar design in `design.json`. Parents use it to:
- generate, review and revise learning activities for children's storybooks;
- split the reading between themselves and a social robot;
- run the reading session. The robot is simulated on screen, with browser speech and facial expressions.

## Run

```bash
node --version      # 20+
npm start           # http://localhost:3000   (PORT=… to change)
npm test            # unit tests (validators, composers, delegation, session loop)
npm run check       # syntax check of all modules
npm run images      # regenerate the sample book illustrations
```

There are no npm dependencies. The server calls the locally installed Claude Code CLI for every model step (`claude -p --output-format json`, started with `CLAUDECODE` removed from the environment). Optional environment variables:
- `SYSTEMX_MODEL` selects a model.
- `CLAUDE_BIN` points to a different binary.

To swap providers, replace `runClaudeCli` / `callModel` in `server/model.js`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 Generate | `[human_1 select]` book | book cards, `renderCreate()` / `case 'book'` in `public/app.js` |
| 1 | `[human_1 specify]` settings | grade and subject menus, `renderCreate()` |
| 1 | `[tool_1 compose]` → generation_request | `composeGenerationRequest()` in `server/compose.js` |
| 1 | `[model select]` → concepts | `selectConcepts()` in `server/operations.js` (validated by `validateConcepts`) |
| 1 | `[model generate]~` → learning_contents | `generateLearningContents()` (validated by `validateLearningContents`) |
| 2 Manual edit | `[human_1 select]` content_part, `[human_1 modify]` | `startEdit()` / `saveEdit()` / `setCorrect()` in `public/app.js` |
| 3 Regenerate | `[human_1 select]` content_parts | ↻ buttons and "Regenerate whole page", `regenerate()` |
| 3 | `[tool_1 compose]` | `composeRegenerationRequest()` |
| 3 | `[model modify]~` | `regenerateContent()` |
| 4 Change concept | `[human_1 select]` concepts_2 | concept menu, `changeConceptFor()` |
| 4 | `[tool_1 compose]`, `[model modify]~` | `composeConceptRequest()`, `changeConcept()` (runs as soon as the concept changes) |
| 5 Collaboration | `[human_1 specify]` mode | mode buttons, `chooseMode()` |
| 5 | `[tool_1 assign]` → delegation | `assignByMode()` in `public/delegation.js` |
| 6 Adjust | `[human_1 modify]` delegation_2 | parent/robot toggles (editor table and reading view), `setOwner()` → `reassign()` |
| 7 Robot reading | `[tool_1 select]` current_robot_component | `currentComponent()` in `public/session.js`, `enterComponent()` |
| 7 | `[model select]` robot_expression | `selectExpression()` (`/api/expression`) |
| 7 | `[tool_2 translate]` robot_speech | `speak()` in `public/robot.js` (Web Speech API) |
| 7 | `[tool_3 execute]` robot_presentation | `robotFaceSvg()`, the animated on-screen robot |
| 7 | `[human_2 specify]` navigation → loop | the child's Repeat and Next buttons, `navigation()` → `navigate()` |
| 8 Parent reading | `[tool_1 select]` current_parent_component | `enterComponent()` (parent branch) |
| 8 | `[human_1 translate]` parent_speech | the "Your turn" script card and the "Done, next" button, `parentDone()` |

Predefined content (`books`, `visual_contexts`, `frameworks`, `prompt_instructions`) lives in `server/data/`. The page illustrations are in `public/books/`.
