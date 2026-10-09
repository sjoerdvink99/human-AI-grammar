# PLAN — System X (two-character motion storytelling)

The design has no goal, descriptions, references or images. From the expressions I read it as an
**interactive story-authoring tool with two characters**:

- a **setting** (story world + two characters) that a model can expand and illustrate with portraits;
- **motion-first beats**: the user performs one character's motion with a puppet, models recognise the
  action, decide whose action it is, generate a proactive motion for that character and a reactive
  motion for the other one, and a scene is composed; then a model narrates the scene as a sentence;
- **text-first beats**: a model writes a story sentence from a direction, and the sentence is turned
  into a two-character motion (via a sentence embedding matched against an action library), or the
  user performs it themselves;
- editing (sentence, motion), regenerating the narration, and playback.

Decision taken without waiting for confirmation (as instructed): the defaults below.

## Stack

- Backend: Node 20, built-in `http` only (no dependencies). `server/`.
- Frontend: vanilla ES modules + Canvas 2D, served statically. `public/`.
- Model provider: one function `callModel(role, prompt, schemaHint)` in `server/model.js` that runs
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Each model role
  (`model_1`…`model_7`) has its own system prompt and model alias (`server/roles.js`).
- Persistence: in-browser state, saved to `localStorage`; export/import JSON.
- Tests: `node --test` for deterministic tools (kinematics, match, compose, translate, validation).

## Representations

| id | type | contents | file |
|---|---|---|---|
| setting | record | `{title, location, era, mood, premise, characters:[{id:'A'|'B', name, description, personality, color}]}`; versions kept | `public/state.js`, validated in `server/validate.js` |
| portraits | visual* | one SVG portrait per character `{character, svg}` | `state.portraits` |
| user_motion | spatial | a character track `{duration, keyframes:[{t,x,y,facing,torso,head,lShoulder,lElbow,rShoulder,rElbow,lHip,lKnee,rHip,rKnee}]}` recorded in the puppet editor | `public/puppet.js` |
| action_embedding | numeric | 8-dim vector in a fixed semantic action space (energy, contact, aggression, affection, locomotion, vertical, upper_body, tempo), each 0..1 | `server/actions.js` |
| active_character | categorical | `'A' \| 'B'` | |
| proactive_motion | spatial | track for the active character | |
| reactive_motion | spatial | track for the other character | |
| scene_motion | spatial | `{duration, tracks:{A,B}}`; versions kept | |
| soft_prompt | numeric | weights over the action library + character one-hot (tool-computed) | `server/tools.js` |
| narration_prompt | multimodal | motion summary + soft prompt + setting, composed into one prompt | `server/tools.js` |
| motion_sentence / regenerated_sentence | language | one narrative sentence describing the scene; versions kept | |
| direction | language | user text: what should happen next | |
| sentence_prompt | language | composed prompt for the story sentence | |
| story_sentence | language | one generated story sentence | |
| sentence_embedding | numeric | 8-dim vector, same space as action_embedding | |
| nearest_actions | selection numeric* | top-k library actions with cosine similarity | |
| generated_motion / combined_motion | spatial | two-character scene for the story sentence | |
| playback | multimodal | animated canvas + caption + speech synthesis | `public/viewer.js` |

## Transformations (process order)

| process | step | implementation |
|---|---|---|
| 1 | model_6 expand~ | `POST /api/setting/expand` → `expandSetting` ; UI: "Expand with AI", review & accept |
| 2 | model_7 generate~ | `POST /api/portraits` → `generatePortraits` (SVG) ; gallery in cast panel |
| 3 | human generate | puppet editor (drag joints, add keyframes) |
| 3 | model_1 extract | `extractActionEmbedding` |
| 3 | model_2 assign | `assignActiveCharacter` |
| 3 | model_3 generate | `generateProactiveMotion` |
| 3 | model_4 generate | `generateReactiveMotion` |
| 3 | tool compose | `composeScene` |
| 4 | model_1 extract, model_2 assign | same functions on scene_motion |
| 4 | tool translate | `toSoftPrompt` |
| 4 | tool compose | `composeNarrationPrompt` |
| 4 | model_6 generate~ | `narrateScene` |
| 5 | tool compose | `composeSentencePrompt` |
| 5 | model_6 generate~ | `generateStorySentence` |
| 6 | model_5 translate | `embedSentence` |
| 6 | tool match | `matchActions` |
| 6 | tool compose | `composeEmbedding` |
| 6 | model_6 assign | `assignCharacterFromSentence` |
| 6 | model_3, model_4 generate, tool compose | as in 3 |
| 7 | human generate + model_3, model_4, tool compose | puppet editor, then same functions |
| 8 | human modify | editable sentence field |
| 9 | human modify | scene keyframe editor |
| 10 | human modify (discard sentence) → model_1, model_2, tool translate, tool compose, model_6 | "Regenerate narration" |
| 11 | tool execute | "Play" — animated canvas + caption + speechSynthesis |

## Open choices and defaults

- Model provider: Claude Code CLI; `model_1`, `model_2`, `model_5` (recognition/embedding) use `haiku`,
  generators use `sonnet`. Override with env `MODEL_<ROLE>`.
- Process 4 runs automatically after process 3; process 6 runs automatically after 5 (button "Turn into motion").
- Layout: left = setting/cast; centre = stage + puppet; right = story beats.
