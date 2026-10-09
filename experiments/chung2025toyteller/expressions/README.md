# System X — two-character motion storytelling

![Screenshot of the rebuilt app](screenshot.webp)

This app was built from the Human-AI grammar design in `design.json`. You can make a story about two characters in two ways:

- **Act it out.** Pose a stick-figure puppet over time. The AI decides which character is acting, cleans up the motion, has the other character react, and narrates the scene in one sentence.
- **Write it.** The AI writes the next sentence from your direction and turns it into a two-character motion. You can also perform that sentence yourself.

Every model step runs through the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment). All calls go through one function, `callModel` in `server/model.js`, so you can swap the provider by editing that file.

## Run

```bash
npm start            # http://localhost:5173  (Node ≥ 20, no dependencies)
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of all modules
node scripts/smoke.mjs http://localhost:5173 all   # end-to-end walk through every model step
```

Environment variables:
- `MODEL_1` … `MODEL_7`: model alias for each model role. Defaults: `haiku` for 1, 2 and 5; `sonnet` for the rest.
- `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`.

## Layout

| path | contents |
|---|---|
| `server/model.js` | `callModel()`: the only provider boundary (Claude CLI) plus JSON extraction and validation with one retry |
| `server/roles.js` | one system prompt and model per model instance (`model_1` … `model_7`) |
| `server/steps.js` | one function per transformation, exposed as `POST /api/step/<name>` |
| `public/shared/motion.js` | the spatial motion representation: pose format, forward kinematics, validation, interpolation, text description for prompts |
| `public/shared/actions.js` | the 8-dimensional action space and the reference action library |
| `public/shared/tools.js` | the deterministic `[tool …]` steps |
| `public/puppet.js` | motion editor for direct manipulation (`[human generate]` and `[human modify]` on motion) |
| `public/viewer.js` | stage rendering, mini viewers, and playback (process 11) |
| `public/app.js` | application state and one function per process |

## Design → code

| process | transformation | code |
|---|---|---|
| 1 | `setting_1 → [model_6 expand]~ → setting_2` | `process1_expandSetting` (app.js) → `STEPS.expandSetting`. You review the proposal, then accept it as a new setting version or discard it |
| 2 | `setting_1 → [model_7 generate]~ → portraits_1*` | `process2_portraits` → `STEPS.generatePortraits` (one SVG per character, sanitised) |
| 3 | `[human generate] user_motion_1` | `MotionEditor` (puppet.js), "Perform a new scene" tab |
| 3 | `[model_1 extract] action_embedding_1` | `STEPS.extractActionEmbedding` |
| 3 | `[model_2 assign] active_character_1` | `STEPS.assignActiveCharacter` |
| 3 | `[model_3 generate] proactive_motion_1` | `STEPS.generateProactiveMotion` |
| 3 | `[model_4 generate] reactive_motion_1` | `STEPS.generateReactiveMotion` |
| 3 | `[tool compose] scene_motion_1` | `composeScene` (shared/tools.js) |
| 4 | `[model_1 extract]`, `[model_2 assign]` on scene_motion_1 | `narrationChain` (app.js), using the same step functions |
| 4 | `[tool translate] soft_prompt_1` | `toSoftPrompt` |
| 4 | `[tool compose] narration_prompt_1` | `composeNarrationPrompt` |
| 4 | `[model_6 generate]~ motion_sentence_1` | `STEPS.narrateScene` |
| 5 | `[tool compose] sentence_prompt_1` | `composeSentencePrompt` |
| 5 | `[model_6 generate]~ story_sentence_1` | `STEPS.generateStorySentence` |
| 6 | `[model_5 translate] sentence_embedding_1` | `STEPS.embedSentence` |
| 6 | `[tool match] nearest_actions_1*` | `matchActions` |
| 6 | `[tool compose] action_embedding_2` | `composeEmbedding` |
| 6 | `[model_6 assign] active_character_2` | `STEPS.assignCharacterFromSentence` |
| 6 | `[model_3 generate]`, `[model_4 generate]`, `[tool compose] generated_motion_1` | as in process 3, without a user performance |
| 7 | `[human generate] user_motion_2` → model_3, model_4, tool compose → `combined_motion_1` | `process7_start` / `process7_combine` ("🎭 Perform it myself" on a written sentence) |
| 8 | `[human modify] motion_sentence_1 → motion_sentence_2` | sentence textarea + "Save edit" (`process8_editSentence`), with versions kept |
| 9 | `[human modify] scene_motion_1 → scene_motion_2` | "✏️ Edit motion" opens the scene in `MotionEditor`; "Save as new motion version" (`process9_save`) |
| 10 | `[human modify]` (discard sentence) → model_1, model_2, tool translate, tool compose, `[model_6 generate]~ regenerated_sentence_1` | "↻ Discard & re-narrate" (`process10_regenerate`) |
| 11 | `[tool execute] playback_1` | "▶ Play" (`process11_play` → `playback` in viewer.js): animation, caption and speech synthesis |

While a process runs, the centre panel lists each of its steps with the actor and the intermediate representation it produced: embedding bars, the chosen character, the soft prompt, and the composed prompts. The same information stays available under "how it was made" on each story card.
