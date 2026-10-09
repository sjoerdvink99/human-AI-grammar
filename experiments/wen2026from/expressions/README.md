# Sanctuary (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. Someone describes what they need support with, answers
three short questions from a guide (place, sounds, companion), and the app generates a personal
360° sanctuary: a panorama skybox, a looping ambient soundscape and an optional animal companion.
The sanctuary runs in the browser and in WebXR headsets. Inside it, the person can talk to the companion
using push-to-talk and hear spoken replies.

## Run

```bash
npm install
npm run dev        # server on :8787, client on http://localhost:5173
# or
npm run build && npm start   # http://localhost:8787
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. Each model step
runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment
(`server/llm.ts`). To choose models per role, set env vars such as `MODEL_MODEL_5=opus` or
`MODEL_DEFAULT=haiku`.

Speech input uses the Web Speech API (Chrome/Edge). In other browsers, type in the text field instead.
For VR, open the app in a WebXR browser (e.g. Quest Browser) over HTTPS or localhost and press
"Enter VR". Holding a controller trigger is push-to-talk.

`npm test` runs the unit tests. `npm run typecheck` runs the TypeScript checker.

## Design → code

| Design step | Implementation |
| --- | --- |
| P1 `(support_need_1)` start | first input box, `client/src/intake.ts` |
| P1 `[model_1 generate]~` → environment/sound/companion question | `askQuestion` in `server/models.ts`, called from `ask()` in `client/src/intake.ts` ("Ask differently" regenerates) |
| P1 `[human specify]` ×3 → `*_preference_1` | answer box in `client/src/intake.ts` |
| P1 `[model_1 compose]~` → `scene_spec_1` | `composeSceneSpec` (`server/models.ts`), schema `SceneSpecSchema` (`shared/types.ts`) |
| P1 `[model_2 expand]~` → `skybox_prompt_1` | `expandSkyboxPrompt` |
| P1 `[model_3 expand]~` → `sound_prompt_1` | `expandSoundPrompt`, schema `SoundPromptSchema` |
| P1 `[model_4 select]` → `companion_choice_1` | `selectCompanion` (enum checked in code) |
| P1 `[model_5 generate]~` → `skybox_hdr_1` | `generateSkybox` + `sanitizeSvg` (server), `svgToEquirectCanvas` (`client/src/tools/cubemap.ts`) |
| P1 `[tool_1 translate]` → `skybox_cubemap_1` | `equirectToCubemap` (`client/src/tools/cubemap.ts`, `cubemapMath.ts`) |
| P1 `[model_6 generate]~` → `soundscape_1` | `generateSoundscape` (`server/models.ts`) + renderer `server/synth.ts` |
| P1 `[tool_1 translate]` → `soundwave_1` | `toSoundwave` (`client/src/tools/audio.ts`) |
| P1 `[tool_1 compose]` → `vr_sanctuary_1` | `composeSanctuary` (`client/src/tools/sanctuary.ts`, companions in `companion.ts`) |
| P2 `(utterance_1: instruction audio)` | push-to-talk speech recognition in `client/src/talk.ts` |
| P2 `[tool_2 generate]` → `reply_1` | `respond` + `speak` (`client/src/tools/responder.ts`) |
| P2 `[human specify]` → back to `utterance_1` (loop) | push-to-talk again; turns kept in `state.p2.turns` |

Steps P1.7–P1.15 run automatically one after another. `client/src/pipeline.ts` shows each one with its
output, and a failed step can be retried.
