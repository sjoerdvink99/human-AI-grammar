# PLAN — System X

The design has no goal, description, representation descriptions, references or images. The plan
below infers the domain from the identifiers: a **parent (human_1)** picks a picture **book**, the system
turns it into **learning contents** (questions, explanations, prompts) tied to selected **concepts**,
the parent edits/regenerates them, **delegates** each part either to a **(virtual) social robot** or to
themselves, and then the **child (human_2)** reads the book with the robot, which speaks with facial
**expressions**, while the parent voices the parts delegated to them.

Recommended defaults taken without waiting (per experiment instructions):

| Open choice | Default |
| --- | --- |
| Stack | Node 20, zero-dependency `node:http` server, vanilla ES-module front end (no build step) |
| Model provider | `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed, behind `callModel()` in `server/model.js` |
| Speech (tool_2 translate) | macOS `say` → WAV on the server; browser `speechSynthesis` fallback |
| Robot | an on-screen animated robot face (no hardware) |
| Persistence | one JSON file per project in `data/projects/`, with full version history of learning contents |
| Layout | four tabs: Setup → Edit → Delegate → Read |
| Books | three original picture books authored for this repo (text + SVG illustration per page) |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| books | `Book[]` multimodal | `{id,title,author,pages:[{page,text,illustration(svg)}]}` | `server/data/books.js` |
| book | `Book` | the chosen book | project state, `public/app.js` |
| visual_contexts | `VisualContext[]` record | `{bookId,page,setting,characters[],objects[],action}` | `server/data/visualContexts.js` |
| frameworks | `Framework[]` record | `{id,name,description,componentTypes:[{type,label,guidance,sharedActor}]}` | `server/data/frameworks.js` |
| prompt_instructions | string | base instruction text for generation, editable in Setup | `server/data/promptInstructions.js` |
| settings | record | `{frameworkId,childAge,domain,maxConcepts,density}` | Setup form, `server/validate.js` |
| generation_request | record | book pages + matching visual contexts + framework + settings + instructions + concept set | `server/tools.js composeGenerationRequest` |
| concepts | `ConceptId[]` categorical | ids from the fixed `CONCEPT_SET` | `server/data/concepts.js` |
| learning_contents | `LearningContent[]` record | `{id,page,concept,age,frameworkId,components:[{id,type,text,expected_answer}]}` | `server/steps.js`, store |
| content_part(s) | selection | component id(s) | Edit view |
| regeneration_request | record | book text, concepts, contents, target part ids | `server/tools.js` |
| concept_request | record | book text, new concepts, contents | `server/tools.js` |
| mode | categorical | `robot` \| `parent` \| `together` | Delegate view |
| delegation | record | `{mode, assignments:{itemId: 'robot'\|'parent'}}` | `server/tools.js assignDelegation` |
| current_robot_component / current_parent_component | record | one session item `{id,page,kind,type,text,actor}` | `public/shared/session.js` |
| robot_expression | categorical | one of `EXPRESSIONS` | `server/steps.js selectRobotExpression` |
| robot_speech | audio | WAV | `server/tools.js translateSpeech` |
| robot_presentation | multimodal | robot face + page + subtitle + audio | `public/robot.js` |
| navigation | categorical | `next` \| `repeat` \| `back` | Read view buttons |
| parent_speech | audio | parent's live voice, cue card in UI | Read view |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | human_1 select book | Setup: book gallery |
| 1 | human_1 specify settings | Setup: settings form |
| 1 | tool_1 compose | `tools.composeGenerationRequest` |
| 1 | model select concepts | `steps.selectConcepts` |
| 1 | model generate ~ | `steps.generateLearningContents` |
| 2 | human_1 select part / modify | Edit: click a part → inline editor → `POST /edit` |
| 3 | human_1 select parts | Edit: part checkboxes |
| 3 | tool_1 compose | `tools.composeRegenerationRequest` |
| 3 | model modify ~ | `steps.regenerateParts` |
| 4 | human_1 select concepts | Edit: concept chips |
| 4 | tool_1 compose | `tools.composeConceptRequest` |
| 4 | model modify ~ | `steps.modifyForConcepts` |
| 5 | human_1 specify mode | Delegate: mode buttons |
| 5 | tool_1 assign | `tools.assignDelegation` |
| 6 | human_1 modify delegation | Delegate: per-item robot/parent toggle |
| 7 | tool_1 select | `session.selectItem` |
| 7 | model select expression | `steps.selectRobotExpression` |
| 7 | tool_2 translate | `tools.translateSpeech` |
| 7 | tool_3 execute | `public/robot.js present` |
| 7 | human_2 specify navigation | Read: Next / Again / Back buttons |
| 7 | tool_1 select (loop) | `session.selectItem` |
| 8 | tool_1 select | `session.selectItem` |
| 8 | human_1 translate | Read: parent cue card, "I said it" |

No steps are added beyond the design. Undo of learning-content versions reuses kept versions (the design
versions `learning_contents_1 → _2`).
