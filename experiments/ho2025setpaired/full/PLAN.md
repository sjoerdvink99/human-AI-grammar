# PLAN — System X (storybook learning activities with a parent–robot team)

The design (`design.json`) has 8 processes. It lists no references or images.

## Stack (repository was empty)
- **Backend:** Node 20 using only the built-in `http` module, no npm dependencies (`server/`).
- **Frontend:** one page in plain ES modules with no build step (`public/`).
- **Model provider:** the `claude -p --output-format json` CLI, started with `CLAUDECODE` removed from the environment. All calls go through one function, `callModel()` in `server/model.js`, so the provider can be swapped.
- **Tests:** `node --test` for the validators, request composers and delegation logic.
- **Persistence:** the parent's project (book, settings, concepts, learning contents, mode, delegation) is saved in the browser's `localStorage`. Content data (books, visual contexts, frameworks, prompt instructions) are JSON and SVG files in `server/data/` and `public/books/`.

## Representations
| id | type | contents | file |
|---|---|---|---|
| books* | `Book[]` {id,title,pages[{text,image}]} | library of 3 original storybooks with SVG page images | `server/data/books.json`, `public/books/*.svg` |
| visual_contexts* | `{bookId,page,description}[]` | predefined descriptions of each page's illustration | `server/data/visual_contexts.json` |
| frameworks* | `{grade,subject,concepts[{id,name,description}]}[]` | concept lists per grade and subject | `server/data/frameworks.json` |
| prompt_instructions | text | the instructions for generating activities | `server/data/prompt_instructions.md` |
| book | `Book` | the chosen book | `state.book` (`public/app.js`) |
| settings | `{grade,subject}` | the chosen grade and subject | `state.settings` |
| generation_request | record | book pages, visual contexts, framework concepts, instructions and settings | `composeGenerationRequest()` in `server/compose.js` |
| concepts* | `{page,conceptId}[]` | one framework concept per page; checked against the framework | `state.concepts` |
| learning_contents* | `{page,conceptId,question,choices[3],answerIndex,explanation,motivation}[]` | per-page activity; checked by `validateLearningContent` | `state.learningContents` |
| content_part | `{page,component}` | the component chosen for editing | editor UI state |
| content_parts | `{page,components[]}` | the component(s), or the whole page, to regenerate | editor UI state |
| regeneration_request | record | `composeRegenerationRequest()` | `server/compose.js` |
| concept_request | record | `composeConceptRequest()` | `server/compose.js` |
| mode | `parent_takeover \| parent_led \| robot_led \| robot_takeover` | the collaboration mode | `state.mode` |
| delegation | `{[page]:{reading,quiz,explanation,motivation: 'parent'\|'robot'}}` | who delivers each component | `state.delegation` |
| current_robot_component / current_parent_component | `{page,component,text}` | the component being delivered now | reading-session state |
| robot_expression | one of a fixed set (happy, curious, thinking, excited, encouraging, surprised, calm) | checked against the set | `/api/expression` |
| robot_speech | audio | browser `speechSynthesis` (tool_2) | `public/robot.js` |
| robot_presentation | on-screen robot face (expression and mouth animation) speaking the text | `public/robot.js` |
| navigation | `repeat \| next` | the child's buttons on the robot | `public/robot.js` |
| parent_speech | audio (not captured) | the parent reads aloud; the app shows a script and a "Done" button | reading view |

## Transformations
| process | actor op | implementation |
|---|---|---|
| P1 | human_1 select (book) | library cards, `#setup` view |
| P1 | human_1 specify (settings) | grade and subject menus |
| P1 | tool_1 compose | `composeGenerationRequest()` in `server/compose.js` |
| P1 | model select (concepts) | `selectConcepts()` in `server/operations.js`, prompt `SELECT_CONCEPTS` |
| P1 | model generate~ | `generateLearningContents()`, prompt `GENERATE` |
| P2 | human_1 select, modify | click a component in the page editor; it becomes editable inline; Save |
| P3 | human_1 select | "↻" per component, or "Regenerate page" |
| P3 | tool_1 compose | `composeRegenerationRequest()` |
| P3 | model modify~ | `regenerateContent()`, prompt `REGENERATE` |
| P4 | human_1 select (concept) | concept menu per page |
| P4 | tool_1 compose, model modify~ | `composeConceptRequest()`, `changeConcept()`, run as soon as the concept changes |
| P5 | human_1 specify (mode) | four mode buttons |
| P5 | tool_1 assign | `assignByMode()` in `public/delegation.js` (shared with tests) |
| P6 | human_1 modify (delegation) | parent/robot toggles per component, in the setup view and during reading |
| P7 | tool_1 select | `nextComponent()` session cursor in `public/session.js` |
| P7 | model select (expression) | `selectExpression()`, prompt `EXPRESSION`, `/api/expression` |
| P7 | tool_2 translate | `speechSynthesis` in `robot.js` |
| P7 | tool_3 execute | simulated robot face that shows the expression while speaking |
| P7 | human_2 specify | child's Repeat and Next buttons on the robot → loops back to tool_1 select |
| P8 | tool_1 select, human_1 translate | parent card with the script and "Done – next"; the robot stays silent |

## Open choices (defaults taken)
- Model provider: Claude Code CLI behind `callModel()`.
- The model cannot see images through `claude -p` with text-only input, so the page text and the predefined visual context stand in for the images.
- Robot: no hardware is available, so the robot is simulated on screen, with browser speech as the TTS engine.
- Layout: three tabs (1 Create, 2 Edit, 3 Read), plus a collaboration panel in Edit.
- Generated content is shown for review in the editor before reading starts (the `~` review).
