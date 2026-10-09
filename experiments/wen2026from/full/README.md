# Sanctuary (System X)

![Screenshot of the rebuilt app](screenshot.webp)

You tell the app what emotional support you need. A Companion Manager asks you three questions: what surroundings you'd like, what ambient sounds, and what kind of companion. Specialised assistants and generation services then build a personal VR sanctuary from your answers: a 360° environment, a looping soundscape, and an embodied companion you can talk to, on a desktop or in a WebXR headset.

The app is built from the Human-AI grammar design in `design.json`. The plan is in `PLAN.md`, and the decisions the design left open are in `NOTES.md`.

## Run

```bash
npm install
npm run dev          # http://localhost:5173 (set PORT to change)
npm run build && npm start   # production build served by Express
npm run typecheck && npm test
```

Requirements:
- The `claude` CLI must be installed and logged in.
- Every model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment, via `callModel()` in `server/provider.ts`.
- `CLAUDE_MODEL` sets the model alias. The default is `sonnet`.
- Speaking to the companion needs a browser with the Web Speech API (Chrome or Edge). Elsewhere, you can type instead.
- A headset must load the page over HTTPS or `localhost` for WebXR to work.

## Design → code

### Process 1: Create personalised sanctuary

| Step | Transformation | Code |
|---|---|---|
| 1 | `[model_1 generate]~` → environment_question | `askEnvironmentQuestion` in `server/steps.ts`; `/api/environment-question` |
| 2 | `[human specify]` → environment_preference | chat input, `handleAnswer` in `src/main.ts` |
| 3 | `[model_1 generate]~` → sound_question | `askSoundQuestion` in `server/steps.ts` |
| 4 | `[human specify]` → sound_preference | `handleAnswer` in `src/main.ts` |
| 5 | `[model_1 generate]~` → companion_question | `askCompanionQuestion` in `server/steps.ts` |
| 6 | `[human specify]` → companion_preference | `handleAnswer` in `src/main.ts` |
| 7 | `[model_1 compose]~` → scene_spec | `composeSceneSpec` in `server/steps.ts` |
| 8 | `[model_2 expand]~` → skybox_prompt | `expandSkyboxPrompt` in `server/steps.ts` |
| 9 | `[model_3 expand]~` → sound_prompt | `expandSoundPrompt` in `server/steps.ts` |
| 10 | `[model_4 select]` → companion_choice | `selectCompanion` in `server/steps.ts`; roster in `shared/companions.ts` |
| 11 | `[model_5 generate]~` → skybox_hdr | `generateSkybox` in `server/steps.ts`; validation in `server/svgSanitize.ts` |
| 12 | `[tool_1 translate]` → skybox_cubemap | `translateSkyboxToCubemap` in `src/vr/sanctuary.ts` |
| 13 | `[model_6 generate]~` → soundscape | `generateSoundscape` in `server/steps.ts`; renderer in `server/soundSynth.ts` |
| 14 | `[tool_1 translate]` → soundwave | `translateSoundscapeToSoundwave` in `src/vr/sanctuary.ts` |
| 15 | `[tool_1 compose]` → vr_sanctuary | `composeSanctuary` in `src/vr/sanctuary.ts`; avatar in `src/vr/avatar.ts` |

`steps` and `runPipeline` in `src/main.ts` orchestrate steps 7–15. Each step is shown as a card with its actor, status, output and Retry/Regenerate controls.

### Process 2: Converse with virtual companion

| Step | Transformation | Code |
|---|---|---|
| 1 | `[tool_2 generate]` vr_sanctuary + utterance → reply | `Conversation.say` in `src/converse.ts`, which calls `/api/converse` → `converse` in `server/steps.ts`, then browser speech synthesis |
| 2 | `[human specify]` → utterance (loop) | push-to-talk: the controller trigger (`onTrigger`), the "Hold to talk" button or Space → `Conversation.startListening` and `stopListening` |

The loop repeats until the user presses **End conversation**.
